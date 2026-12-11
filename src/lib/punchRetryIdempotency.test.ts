// @vitest-environment node
// Part 3 retry-duplicate protection, proved in in-memory PostgreSQL. No live data is touched.
// The tablet now sends its own punch id and the SAME id on the automatic retry. This proves the
// database side: the second insert with that id is refused with 23505 on time_punches_pkey, the
// table keeps exactly one row, the punch history (migration 0141) records exactly one insert, and
// a BEFORE INSERT side effect (like resolve_or_create_shift_id creating a shift) rolls back with it.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isAlreadySavedError, newPunchId } from './punchTapGuard';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const WORKER = U(4), LOC = U(100);
let db: PGlite;

async function asKiosk() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '{"role":"anon"}', false); SET ROLE anon;`);
}
async function asOwner() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TABLE profiles(id uuid PRIMARY KEY, is_active boolean NOT NULL DEFAULT true);
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE scheduled_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), note text);
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE time_punches(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      shift_id uuid REFERENCES scheduled_shifts(id) ON DELETE SET NULL,
      punch_type text NOT NULL, punch_time timestamptz NOT NULL DEFAULT now(), created_at timestamptz DEFAULT now(),
      notes text, approved_by uuid, approved_at timestamptz, location_id uuid REFERENCES locations(id),
      is_auto_punched_out boolean NOT NULL DEFAULT false, has_break_violation boolean NOT NULL DEFAULT false,
      has_overtime boolean NOT NULL DEFAULT false, has_extended_break boolean NOT NULL DEFAULT false,
      created_by uuid, edited_by uuid, edited_at timestamptz, break_type text);
    ALTER TABLE time_punches ENABLE ROW LEVEL SECURITY;
    -- Same shape as live "Allow punch clock inserts" (INSERT, checks only that the profile is active).
    CREATE POLICY "Allow punch clock inserts" ON time_punches FOR INSERT WITH CHECK (
      EXISTS (SELECT 1 FROM profiles WHERE profiles.id = time_punches.user_id AND profiles.is_active = true));
    GRANT SELECT ON profiles TO anon, authenticated;
    GRANT INSERT ON time_punches TO anon, authenticated, service_role;
    GRANT INSERT ON scheduled_shifts TO anon, authenticated;
    -- Stand-in for the live BEFORE INSERT resolve_or_create_shift_id: creates a shift when none given.
    CREATE FUNCTION resolve_or_create_shift_id() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      IF NEW.shift_id IS NULL THEN
        INSERT INTO scheduled_shifts(note) VALUES ('auto for ' || NEW.id) RETURNING id INTO NEW.shift_id;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER trg_resolve_shift_id BEFORE INSERT ON time_punches FOR EACH ROW EXECUTE FUNCTION resolve_or_create_shift_id();
    CREATE FUNCTION has_role_or_higher(uuid, text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT false $$;
    CREATE FUNCTION has_location_access(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT false $$;
    INSERT INTO profiles(id) VALUES ('${WORKER}');
    INSERT INTO locations VALUES ('${LOC}');
  `);
  await db.exec(readFileSync('drizzle/migrations/0141_time_punch_history.sql', 'utf8'));
}, 30000);

afterAll(async () => { await db?.close(); });

const tapSql = (id: string) => `INSERT INTO time_punches(id,user_id,punch_type,punch_time,location_id,created_by)
  VALUES ('${id}','${WORKER}','clock_in','2026-12-10 17:00:07.123+00','${LOC}','${WORKER}')`;

describe('retrying the same tap (same punch id)', () => {
  it('the retry is refused on time_punches_pkey and the app reads that as "already saved"', async () => {
    const id = newPunchId();
    await asKiosk();
    await db.exec(tapSql(id)); // first request lands
    let err: any = null;
    try { await db.exec(tapSql(id)); } catch (e: any) { err = e; } // the retry
    expect(err).not.toBeNull();
    expect(err.code).toBe('23505');
    expect(isAlreadySavedError({ code: err.code, message: err.message })).toBe(true);

    await asOwner();
    const punches = (await db.query<any>(`SELECT id, shift_id, punch_time FROM time_punches WHERE id = $1`, [id])).rows;
    expect(punches).toHaveLength(1);
    // The refused retry's BEFORE INSERT side effect rolled back: exactly one auto shift exists.
    const shifts = (await db.query<any>(`SELECT id FROM scheduled_shifts WHERE note = $1`, [`auto for ${id}`])).rows;
    expect(shifts).toHaveLength(1);
    expect(shifts[0].id).toBe(punches[0].shift_id);
    // Punch history logs exactly one kiosk insert for it.
    const hist = (await db.query<any>(`SELECT action, actor_source FROM time_punch_history WHERE punch_id = $1`, [id])).rows;
    expect(hist).toEqual([{ action: 'insert', actor_source: 'kiosk' }]);
    // Seconds and milliseconds saved exactly as tapped.
    expect(new Date(punches[0].punch_time).toISOString()).toBe('2026-12-10T17:00:07.123Z');
  });

  it('two real taps (two ids) are two rows, same as today', async () => {
    const a = newPunchId(), b = newPunchId();
    await asKiosk();
    await db.exec(tapSql(a));
    await db.exec(tapSql(b));
    await asOwner();
    const n = (await db.query<any>(`SELECT count(*)::int n FROM time_punches WHERE id IN ($1,$2)`, [a, b])).rows[0].n;
    expect(n).toBe(2);
  });

  it('a punch without a client id still gets one from the column default (other writers unchanged)', async () => {
    await asKiosk();
    await db.exec(`INSERT INTO time_punches(user_id,punch_type,location_id,created_by) VALUES ('${WORKER}','clock_out','${LOC}','${WORKER}')`);
    await asOwner();
    const n = (await db.query<any>(`SELECT count(*)::int n FROM time_punches WHERE punch_type = 'clock_out'`)).rows[0].n;
    expect(n).toBe(1);
  });
});
