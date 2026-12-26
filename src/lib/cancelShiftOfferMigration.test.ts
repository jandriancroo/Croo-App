// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = { schedule: id(1), shift: id(2), owner: id(3), claimer: id(4), offer: id(5), location: id(6), otherLoc: id(7), manager: id(8), gm: id(9), stranger: id(10), otherMgr: id(11) };
const sql = readFileSync('supabase/migrations/0167_cancel_shift_offer.sql', 'utf8');

async function setup(opts: { status?: string; started?: boolean } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE test_uid (uid uuid);
    INSERT INTO test_uid VALUES ('${ids.owner}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT uid FROM test_uid $$;
    CREATE TABLE schedules (id uuid PRIMARY KEY, location_id uuid);
    CREATE TABLE scheduled_shifts (id uuid PRIMARY KEY, schedule_id uuid, user_id uuid);
    CREATE TABLE shift_offers (id uuid PRIMARY KEY, shift_id uuid, offered_by_user_id uuid, claimed_by_user_id uuid, status text, updated_at timestamptz,
      CONSTRAINT shift_offers_status_check CHECK (status = ANY (ARRAY['available','claimed','approved','denied','cancelled'])));
    CREATE TABLE shift_offer_claims (shift_offer_id uuid, user_id uuid, created_at timestamptz DEFAULT now(), UNIQUE(shift_offer_id, user_id));
    CREATE TABLE managers (user_id uuid, location_id uuid);
    CREATE FUNCTION _is_shift_manager_plus(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM managers WHERE user_id = u) $$;
    CREATE FUNCTION has_location_access(u uuid, l uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM managers WHERE user_id = u AND location_id = l) $$;
    CREATE FUNCTION _shift_has_started(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT ${opts.started ? 'true' : 'false'} $$;
    INSERT INTO schedules VALUES ('${ids.schedule}', '${ids.location}');
    INSERT INTO scheduled_shifts VALUES ('${ids.shift}', '${ids.schedule}', '${ids.owner}');
    INSERT INTO shift_offers (id, shift_id, offered_by_user_id, claimed_by_user_id, status) VALUES ('${ids.offer}', '${ids.shift}', '${ids.owner}', ${opts.status === 'claimed' ? `'${ids.claimer}'` : 'NULL'}, '${opts.status ?? 'available'}');
    ${opts.status === 'claimed' ? `INSERT INTO shift_offer_claims (shift_offer_id, user_id) VALUES ('${ids.offer}', '${ids.claimer}');` : ''}
    INSERT INTO managers VALUES ('${ids.manager}', '${ids.location}'), ('${ids.gm}', '${ids.location}'), ('${ids.otherMgr}', '${ids.otherLoc}');
  `);
  await db.exec(sql);
  return db;
}
const as = (db: PGlite, uid: string | null) => db.exec(`UPDATE test_uid SET uid = ${uid ? `'${uid}'` : 'NULL'}`);
const cancel = (db: PGlite) => db.query(`SELECT cancel_shift_offer('${ids.offer}')`);
const status = async (db: PGlite) => (await db.query<{ status: string }>(`SELECT status FROM shift_offers WHERE id = '${ids.offer}'`)).rows[0].status;

describe('cancel_shift_offer (0167)', () => {
  it('poster cancels an available offer; shift stays with its owner', async () => {
    const db = await setup();
    await cancel(db);
    expect(await status(db)).toBe('cancelled');
    expect((await db.query<{ user_id: string }>(`SELECT user_id FROM scheduled_shifts`)).rows[0].user_id).toBe(ids.owner);
  }, 60000);

  it('poster cancels a claimed (awaiting approval) offer; claims kept as history', async () => {
    const db = await setup({ status: 'claimed' });
    await cancel(db);
    expect(await status(db)).toBe('cancelled');
    expect((await db.query<{ n: number }>(`SELECT count(*)::int n FROM shift_offer_claims`)).rows[0].n).toBe(1);
  }, 60000);

  it("store manager and general manager can cancel someone else's offer", async () => {
    for (const who of [ids.manager, ids.gm]) {
      const db = await setup({ status: 'claimed' });
      await as(db, who);
      await cancel(db);
      expect(await status(db)).toBe('cancelled');
    }
  }, 60000);

  it('another team member, a manager at another store, and signed-out are refused', async () => {
    for (const who of [ids.stranger, ids.claimer, ids.otherMgr, null]) {
      const db = await setup();
      await as(db, who);
      await expect(cancel(db)).rejects.toThrow(/Only the person who posted|Not signed in/);
      expect(await status(db)).toBe('available');
    }
  }, 60000);

  it('approved offers and started shifts are refused; cancelling twice is harmless', async () => {
    const approved = await setup({ status: 'approved' });
    await expect(cancel(approved)).rejects.toThrow(/no longer open/);
    const started = await setup({ started: true });
    await expect(cancel(started)).rejects.toThrow(/already started/);
    const twice = await setup();
    await cancel(twice); await cancel(twice);
    expect(await status(twice)).toBe('cancelled');
  }, 60000);

  it('anon cannot execute it', async () => {
    const db = await setup();
    const r = await db.query<{ ok: boolean }>(`SELECT has_function_privilege('anon', 'public.cancel_shift_offer(uuid)', 'EXECUTE') ok`);
    expect(r.rows[0].ok).toBe(false);
  }, 60000);
});
