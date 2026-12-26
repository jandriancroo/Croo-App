// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = { loc: id(1), otherLoc: id(2), sched: id(3), shift: id(4), owner: id(10), maya: id(11), leo: id(12), mgr: id(13), outsider: id(14) };
const sql = readFileSync('supabase/migrations/0174_direct_shift_offer.sql', 'utf8');

async function setup() {
  const db = new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE TABLE test_uid (uid uuid); INSERT INTO test_uid VALUES (NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT uid FROM test_uid $$;
CREATE TABLE profiles (id uuid primary key, full_name text, nickname text, is_active boolean default true);
CREATE TABLE schedules (id uuid PRIMARY KEY, location_id uuid);
CREATE TABLE scheduled_shifts (id uuid PRIMARY KEY, schedule_id uuid, user_id uuid, shift_date date, start_time time, end_time time, template_id uuid);
CREATE TABLE shift_templates (id uuid primary key, position text);
CREATE TABLE user_locations (user_id uuid, location_id uuid);
CREATE TABLE user_roles (user_id uuid, role text);
CREATE TABLE alert_queue (id serial, alert_type text, dedup_key text unique, location_id uuid, payload jsonb);
CREATE TABLE shift_offers (id uuid PRIMARY KEY default gen_random_uuid(), shift_id uuid, offered_by_user_id uuid, claimed_by_user_id uuid, status text default 'available', created_at timestamptz default now(), updated_at timestamptz default now(), approved_at timestamptz, approved_by_user_id uuid, approved_via text);
CREATE TABLE shift_offer_claims (id uuid primary key default gen_random_uuid(), shift_offer_id uuid, user_id uuid);
CREATE FUNCTION has_location_access(u uuid, l uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_locations WHERE user_id = u AND location_id = l) $$;
CREATE FUNCTION _is_shift_manager_plus(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = u AND role IN ('manager','general_manager','admin','org_admin','brand_admin','super_admin')) $$;
CREATE FUNCTION _shift_has_started(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
ALTER TABLE shift_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_offer_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view shift offers at their locations" ON shift_offers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can offer their own shifts" ON shift_offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Admins/managers can offer shifts" ON shift_offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Users can claim available offers" ON shift_offers FOR UPDATE USING (status = 'available' AND claimed_by_user_id IS NULL) WITH CHECK (auth.uid() = claimed_by_user_id AND status = 'claimed');
CREATE POLICY "Users can view shift claims at their locations" ON shift_offer_claims FOR SELECT USING (true);
CREATE POLICY "Users can create shift claims" ON shift_offer_claims FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
GRANT ALL ON shift_offers, shift_offer_claims TO anon, authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT SELECT, UPDATE ON test_uid TO authenticated;
CREATE FUNCTION trg_shift_offer_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'shift_offers' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'available' THEN
      PERFORM _shift_offer_push(NEW.id, 'offered');
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $$;
`);
  await db.exec(sql);
  await db.exec(`
INSERT INTO profiles (id, full_name) VALUES ('${ids.owner}','Krissy Christian'),('${ids.maya}','Maya Lopez'),('${ids.leo}','Leo Park'),('${ids.mgr}','Manny Manager'),('${ids.outsider}','Olive Other');
INSERT INTO schedules VALUES ('${ids.sched}','${ids.loc}');
INSERT INTO scheduled_shifts VALUES ('${ids.shift}','${ids.sched}','${ids.owner}','2026-12-29','10:00','16:00',NULL);
INSERT INTO user_locations VALUES ('${ids.owner}','${ids.loc}'),('${ids.maya}','${ids.loc}'),('${ids.leo}','${ids.loc}'),('${ids.mgr}','${ids.loc}'),('${ids.outsider}','${ids.otherLoc}');
INSERT INTO user_roles VALUES ('${ids.mgr}','manager');
`);
  // Push trigger uses the real function body from the migration.
  await db.exec(`CREATE TRIGGER shift_offer_push AFTER INSERT OR UPDATE ON shift_offers FOR EACH ROW EXECUTE FUNCTION trg_shift_offer_push();`);
  return db;
}
const as = (db: PGlite, uid: string | null) => db.exec(`UPDATE test_uid SET uid = ${uid ? `'${uid}'` : 'NULL'}`);
const one = async <T = any>(db: PGlite, q: string) => (await db.query<T>(q)).rows[0];
const pushes = async (db: PGlite) => (await db.query<{ kind: string; users: string[] }>(`SELECT payload->'data'->>'kind' kind, ARRAY(SELECT jsonb_array_elements_text(payload->'user_ids')) users FROM alert_queue ORDER BY id`)).rows;

async function visibleTo(db: PGlite, uid: string) {
  await db.exec(`SET ROLE authenticated`);
  await as(db, uid);
  const r = await db.query<{ n: number }>(`SELECT count(*)::int n FROM shift_offers`);
  await db.exec(`RESET ROLE`);
  return r.rows[0].n;
}

describe('0174 direct shift offer migration', () => {
  it('is idempotent', async () => {
    const db = await setup();
    await db.exec(sql);
  }, 60000);

  it('direct offer: only recipient pinged; visible to recipient, offerer, manager; hidden from other staff', async () => {
    const db = await setup();
    await as(db, ids.owner);
    const offerId = (await one(db, `SELECT offer_shift_direct('${ids.shift}','${ids.maya}') id`)).id;
    const p = await pushes(db);
    expect(p).toEqual([{ kind: 'direct_offered', users: [ids.maya] }]);
    expect(await visibleTo(db, ids.maya)).toBe(1);
    expect(await visibleTo(db, ids.owner)).toBe(1);
    expect(await visibleTo(db, ids.mgr)).toBe(1);
    expect(await visibleTo(db, ids.leo)).toBe(0);
    expect(offerId).toBeTruthy();
  }, 60000);

  it('pool offer unchanged: store gets "offered", everyone at the store can read it', async () => {
    const db = await setup();
    await db.exec(`INSERT INTO shift_offers (shift_id, offered_by_user_id, status) VALUES ('${ids.shift}','${ids.owner}','available')`);
    expect((await pushes(db)).map((x) => x.kind)).toEqual(['offered']);
    expect(await visibleTo(db, ids.leo)).toBe(1);
  }, 60000);

  it('recipient deny pings the offerer only; managers still see the passed card; others cannot deny', async () => {
    const db = await setup();
    await as(db, ids.owner);
    const offerId = (await one(db, `SELECT offer_shift_direct('${ids.shift}','${ids.maya}') id`)).id;
    await as(db, ids.leo);
    await expect(db.query(`SELECT decline_direct_shift_offer('${offerId}')`)).rejects.toThrow(/Only the person/);
    await as(db, ids.maya);
    await db.query(`SELECT decline_direct_shift_offer('${offerId}')`);
    const row = await one(db, `SELECT status, direct_state, direct_action_role FROM shift_offers WHERE id = '${offerId}'`);
    expect(row).toEqual({ status: 'available', direct_state: 'declined', direct_action_role: 'recipient' });
    const p = await pushes(db);
    expect(p[1]).toEqual({ kind: 'direct_declined', users: [ids.owner] });
    expect(p[1].users).not.toContain(ids.mgr);
    expect(await visibleTo(db, ids.mgr)).toBe(1);
    expect(await visibleTo(db, ids.leo)).toBe(0);
  }, 60000);

  it('redirect and send-to-pool reuse the same row (no duplicate offers)', async () => {
    const db = await setup();
    await as(db, ids.owner);
    const offerId = (await one(db, `SELECT offer_shift_direct('${ids.shift}','${ids.maya}') id`)).id;
    await expect(db.query(`SELECT offer_shift_direct('${ids.shift}','${ids.leo}')`)).rejects.toThrow(/already in the marketplace/);
    await as(db, ids.maya);
    await db.query(`SELECT decline_direct_shift_offer('${offerId}')`);
    await as(db, ids.owner);
    await db.query(`SELECT redirect_direct_shift_offer('${offerId}','${ids.leo}')`);
    expect((await one(db, `SELECT count(*)::int n FROM shift_offers`)).n).toBe(1);
    expect(await one(db, `SELECT offered_to_user_id, direct_state, direct_seq FROM shift_offers`)).toEqual({ offered_to_user_id: ids.leo, direct_state: 'pending', direct_seq: 1 });
    const p = await pushes(db);
    expect(p[p.length - 1]).toEqual({ kind: 'direct_offered', users: [ids.leo] });
    expect(await visibleTo(db, ids.maya)).toBe(0); // old recipient no longer sees it
    expect(await visibleTo(db, ids.leo)).toBe(1);
    await as(db, ids.owner);
    await db.query(`SELECT send_direct_shift_offer_to_pool('${offerId}')`);
    expect((await one(db, `SELECT count(*)::int n FROM shift_offers`)).n).toBe(1);
    expect(await one(db, `SELECT offer_target, offered_to_user_id FROM shift_offers`)).toEqual({ offer_target: 'pool', offered_to_user_id: null });
    expect(await visibleTo(db, ids.maya)).toBe(1); // pool: everyone
    const hist = (await db.query<{ action: string }>(`SELECT action FROM shift_offer_direct_history ORDER BY created_at`)).rows.map((r) => r.action);
    expect(hist).toEqual(['offered', 'declined', 'redirected', 'to_pool']);
  }, 60000);

  it('manager deny for the recipient is labeled manager', async () => {
    const db = await setup();
    await as(db, ids.owner);
    const offerId = (await one(db, `SELECT offer_shift_direct('${ids.shift}','${ids.maya}') id`)).id;
    await as(db, ids.mgr);
    await db.query(`SELECT manager_decline_direct_shift_offer('${offerId}')`);
    expect((await one(db, `SELECT direct_action_role FROM shift_offers`)).direct_action_role).toBe('manager');
    await as(db, ids.leo);
    await expect(db.query(`SELECT manager_decline_direct_shift_offer('${offerId}')`)).rejects.toThrow(/Only a manager/);
  }, 60000);

  it('Andy B: another staff member cannot claim or hijack a direct offer; the recipient can', async () => {
    const db = await setup();
    await as(db, ids.owner);
    const offerId = (await one(db, `SELECT offer_shift_direct('${ids.shift}','${ids.maya}') id`)).id;
    await db.exec(`SET ROLE authenticated`);
    await as(db, ids.leo);
    const hijack = await db.query(`UPDATE shift_offers SET status = 'claimed', claimed_by_user_id = '${ids.leo}' WHERE id = '${offerId}'`);
    expect(hijack.affectedRows ?? 0).toBe(0);
    await expect(db.query(`INSERT INTO shift_offer_claims (shift_offer_id, user_id) VALUES ('${offerId}','${ids.leo}')`)).rejects.toThrow(/row-level security/);
    await as(db, ids.maya);
    await db.query(`INSERT INTO shift_offer_claims (shift_offer_id, user_id) VALUES ('${offerId}','${ids.maya}')`);
    const ok = await db.query(`UPDATE shift_offers SET status = 'claimed', claimed_by_user_id = '${ids.maya}' WHERE id = '${offerId}'`);
    expect(ok.affectedRows).toBe(1);
    await db.exec(`RESET ROLE`);
    expect(await one(db, `SELECT status, direct_state FROM shift_offers`)).toEqual({ status: 'claimed', direct_state: 'claimed' });
  }, 60000);

  it('Andy B: pool claims are location-scoped', async () => {
    const db = await setup();
    const offerId = (await one(db, `INSERT INTO shift_offers (shift_id, offered_by_user_id, status) VALUES ('${ids.shift}','${ids.owner}','available') RETURNING id`)).id;
    await db.exec(`SET ROLE authenticated`);
    await as(db, ids.outsider);
    const r = await db.query(`UPDATE shift_offers SET status = 'claimed', claimed_by_user_id = '${ids.outsider}' WHERE id = '${offerId}'`);
    expect(r.affectedRows ?? 0).toBe(0);
    await as(db, ids.leo);
    const ok = await db.query(`UPDATE shift_offers SET status = 'claimed', claimed_by_user_id = '${ids.leo}' WHERE id = '${offerId}'`);
    expect(ok.affectedRows).toBe(1);
    await db.exec(`RESET ROLE`);
  }, 60000);

  it('Andy A: anon has no access; authenticated cannot truncate', async () => {
    const db = await setup();
    for (const t of ['shift_offers', 'shift_offer_direct_history']) {
      expect((await one(db, `SELECT has_table_privilege('anon','public.${t}','SELECT') a, has_table_privilege('authenticated','public.${t}','TRUNCATE') b`))).toEqual({ a: false, b: false });
    }
  }, 60000);

  it('clients cannot create or retarget a direct offer by plain insert/update', async () => {
    const db = await setup();
    await expect(db.query(`INSERT INTO shift_offers (shift_id, offered_by_user_id, status, offer_target, offered_to_user_id) VALUES ('${ids.shift}','${ids.owner}','available','direct','${ids.maya}')`)).rejects.toThrow(/offer_shift_direct/);
    const offerId = (await one(db, `INSERT INTO shift_offers (shift_id, offered_by_user_id, status) VALUES ('${ids.shift}','${ids.owner}','available') RETURNING id`)).id;
    await expect(db.query(`UPDATE shift_offers SET offer_target = 'direct', offered_to_user_id = '${ids.leo}' WHERE id = '${offerId}'`)).rejects.toThrow(/direct offer actions/);
  }, 60000);
});
