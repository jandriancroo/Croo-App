// @vitest-environment node
// Paired tablet early clock-in lookup: only the two early fields, only the tablet's own store,
// only an active (not revoked) paired device. labor_rules policies unchanged.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = {
  mh: id(1), sewell: id(2),
  devMH: id(11), devSewell: id(12), devRevoked: id(13),
  manager: id(21), staff: id(22),
};
const migration = readFileSync('supabase/migrations/20261227190000_punch_device_clock_in_rules.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/punch_device_clock_in_rules.down.sql', 'utf8');

let db: PGlite;

async function as(role: 'anon' | 'authenticated', uid: string | null) {
  await db.exec(`RESET ROLE; UPDATE test_uid SET uid = ${uid ? `'${uid}'` : 'NULL'}; SET ROLE ${role};`);
}
async function lookup(loc: string | null) {
  const r = await db.query<{ allow_early_clock_in: boolean; early_clock_in_minutes: number }>(
    `SELECT * FROM public.punch_device_clock_in_rules(${loc ? `'${loc}'` : 'NULL'})`,
  );
  return r.rows;
}
async function policies() {
  await db.exec('RESET ROLE');
  const r = await db.query(`SELECT policyname, cmd, roles::text, qual, with_check FROM pg_policies WHERE tablename = 'labor_rules' ORDER BY policyname`);
  return JSON.stringify(r.rows);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE TABLE test_uid (uid uuid); INSERT INTO test_uid VALUES (NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT uid FROM test_uid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT SELECT, UPDATE ON test_uid TO authenticated, anon;
CREATE TABLE punch_clock_devices (id uuid primary key default gen_random_uuid(), auth_user_id uuid, location_id uuid, revoked_at timestamptz);
CREATE TABLE user_locations (user_id uuid, location_id uuid);
CREATE TABLE labor_rules (id uuid primary key default gen_random_uuid(), location_id uuid, allow_unscheduled_clock_in boolean default true,
  allow_early_clock_in boolean default true, early_clock_in_minutes integer default 30, meal_break_duration integer, rest_break_duration integer);
CREATE FUNCTION is_punch_device(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL) $$;
CREATE FUNCTION punch_device_location(_user_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT location_id FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL LIMIT 1 $$;
CREATE FUNCTION has_location_access(u uuid, l uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM user_locations WHERE user_id = u AND location_id = l) $$;
ALTER TABLE labor_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anon can read labor rules for kiosk" ON labor_rules FOR SELECT TO anon USING (true);
CREATE POLICY "Users can view labor rules for their locations" ON labor_rules FOR SELECT TO public USING (has_location_access(auth.uid(), location_id));
GRANT SELECT ON labor_rules TO anon, authenticated;
INSERT INTO labor_rules (location_id, allow_early_clock_in, early_clock_in_minutes, meal_break_duration, rest_break_duration) VALUES
  ('${ids.mh}', true, 3, NULL, NULL), ('${ids.sewell}', true, 3, 30, 10);
INSERT INTO punch_clock_devices (auth_user_id, location_id, revoked_at) VALUES
  ('${ids.devMH}', '${ids.mh}', NULL), ('${ids.devSewell}', '${ids.sewell}', NULL), ('${ids.devRevoked}', '${ids.mh}', now());
INSERT INTO user_locations VALUES ('${ids.manager}', '${ids.mh}');
`);
});

describe('punch_device_clock_in_rules migration', () => {
  let before = '';
  it('applies and leaves labor_rules policies unchanged', async () => {
    before = await policies();
    await db.exec(migration);
    expect(await policies()).toBe(before);
  });

  it('reproduces today: paired tablet reads no labor_rules row directly', async () => {
    await as('authenticated', ids.devMH);
    const r = await db.query(`SELECT * FROM labor_rules WHERE location_id = '${ids.mh}'`);
    expect(r.rows.length).toBe(0);
    await as('authenticated', ids.manager);
    const m = await db.query(`SELECT * FROM labor_rules WHERE location_id = '${ids.mh}'`);
    expect(m.rows.length).toBe(1);
  });

  it('paired tablet gets only the two early clock-in fields for its own store', async () => {
    await as('authenticated', ids.devMH);
    expect(await lookup(ids.mh)).toEqual([{ allow_early_clock_in: true, early_clock_in_minutes: 3 }]);
    await as('authenticated', ids.devSewell);
    expect(await lookup(ids.sewell)).toEqual([{ allow_early_clock_in: true, early_clock_in_minutes: 3 }]);
  });

  it('paired tablet cannot get another store', async () => {
    await as('authenticated', ids.devMH);
    expect(await lookup(ids.sewell)).toEqual([]);
    expect(await lookup(null)).toEqual([]);
  });

  it('revoked device, manager, staff, and signed-out get nothing', async () => {
    await as('authenticated', ids.devRevoked);
    expect(await lookup(ids.mh)).toEqual([]);
    await as('authenticated', ids.manager);
    expect(await lookup(ids.mh)).toEqual([]);
    await as('authenticated', ids.staff);
    expect(await lookup(ids.mh)).toEqual([]);
    await as('anon', null);
    await expect(lookup(ids.mh)).rejects.toThrow(/permission denied/);
  });

  it('tablet still cannot read the full labor_rules row (break lengths stay hidden)', async () => {
    await as('authenticated', ids.devSewell);
    const r = await db.query(`SELECT * FROM labor_rules WHERE location_id = '${ids.sewell}'`);
    expect(r.rows.length).toBe(0);
  });

  it('undo drops the function and leaves policies unchanged', async () => {
    await db.exec('RESET ROLE');
    await db.exec(undo);
    const r = await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'punch_device_clock_in_rules'`);
    expect((r.rows[0] as any).n).toBe(0);
    expect(await policies()).toBe(before);
  });
});
