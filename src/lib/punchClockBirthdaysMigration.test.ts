// @vitest-environment node
// Migration 0145_punch_clock_store_birthdays on a real Postgres (PGlite): paired tablet gets only its own
// store's names + birth month/day; nobody else gets anything; no table / policy / punch data changes.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('drizzle/migrations/0145_punch_clock_store_birthdays.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/0145_punch_clock_store_birthdays.down.sql', 'utf8');

const STORE = '10000000-0000-0000-0000-000000000001';
const OTHER = '10000000-0000-0000-0000-000000000002';
const TABLET = '20000000-0000-0000-0000-000000000001';      // device user paired to STORE
const OLD_TABLET = '20000000-0000-0000-0000-000000000002';  // revoked device at STORE
const OTHER_TABLET = '20000000-0000-0000-0000-000000000003';// device at OTHER
const MANAGER = '30000000-0000-0000-0000-000000000001';     // normal user (not a device)
const ANA = '40000000-0000-0000-0000-000000000001';  // STORE, active, birthday
const BO = '40000000-0000-0000-0000-000000000002';   // STORE, inactive
const CY = '40000000-0000-0000-0000-000000000003';   // STORE, no birthday
const DEE = '40000000-0000-0000-0000-000000000004';  // OTHER store only

async function setup() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text, birthday date, is_active boolean, phone text, hourly_wage numeric);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE punch_clock_devices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_user_id uuid UNIQUE, location_id uuid, revoked_at timestamptz);
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, punch_time timestamptz);
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE user_locations ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA public TO authenticated, anon;
    INSERT INTO profiles VALUES
      ('${ANA}', 'Ana Ruiz', '1990-12-13', true, '555', 20),
      ('${BO}', 'Bo Li', '1991-12-13', false, '556', 21),
      ('${CY}', 'Cy Doe', NULL, true, '557', 22),
      ('${DEE}', 'Dee Fox', '1992-12-13', true, '558', 23);
    INSERT INTO user_locations VALUES ('${ANA}','${STORE}'),('${BO}','${STORE}'),('${CY}','${STORE}'),('${DEE}','${OTHER}');
    INSERT INTO punch_clock_devices(auth_user_id, location_id, revoked_at) VALUES
      ('${TABLET}','${STORE}',NULL),('${OLD_TABLET}','${STORE}',now()),('${OTHER_TABLET}','${OTHER}',NULL);
    INSERT INTO time_punches(user_id, punch_time) VALUES ('${ANA}', now());`);
  await db.exec(sql);
  return db;
}
const as = (db: PGlite, uid: string) => db.exec(`RESET ROLE; SET test.uid = '${uid}'; SET ROLE authenticated`);
const call = async (db: PGlite, loc: string) =>
  (await db.query<any>(`SELECT * FROM public.punch_clock_store_birthdays('${loc}') ORDER BY display_name`)).rows;

describe('0145 punch_clock_store_birthdays', () => {
  it('paired tablet gets active staff at its own store with only name + month/day', async () => {
    const db = await setup();
    await as(db, TABLET);
    const rows = await call(db, STORE);
    expect(rows).toEqual([{ id: ANA, first_name: 'Ana', display_name: 'Ana Ruiz', birth_month: 12, birth_day: 13 }]);
    expect(Object.keys(rows[0]).sort()).toEqual(['birth_day', 'birth_month', 'display_name', 'first_name', 'id']);
  });

  it('tablet still cannot read user_locations / profiles directly (no broad policy added)', async () => {
    const db = await setup();
    await as(db, TABLET);
    await expect(db.query('SELECT * FROM user_locations')).rejects.toThrow();
  });

  it('another store, a revoked tablet, a normal user and no user all get nothing', async () => {
    const db = await setup();
    await as(db, TABLET);
    expect(await call(db, OTHER)).toEqual([]);
    await as(db, OLD_TABLET);
    expect(await call(db, STORE)).toEqual([]);
    await as(db, OTHER_TABLET);
    expect(await call(db, STORE)).toEqual([]);
    expect((await call(db, OTHER)).map((r: any) => r.id)).toEqual([DEE]);
    await as(db, MANAGER);
    expect(await call(db, STORE)).toEqual([]);
    await db.exec(`RESET ROLE; RESET test.uid; SET ROLE authenticated`);
    expect(await call(db, STORE)).toEqual([]);
  });

  it('anon cannot execute it', async () => {
    const db = await setup();
    await db.exec(`RESET ROLE; SET test.uid = '${TABLET}'; SET ROLE anon`);
    await expect(call(db, STORE)).rejects.toThrow(/permission denied/);
  });

  it('is idempotent, touches no data, and the undo removes it', async () => {
    const db = await setup();
    await db.exec(sql);
    const punches = (await db.query<any>('SELECT count(*)::int n FROM time_punches')).rows[0].n;
    expect(punches).toBe(1);
    const policies = (await db.query<any>("SELECT count(*)::int n FROM pg_policies")).rows[0].n;
    expect(policies).toBe(0);
    await db.exec(undo);
    const fn = (await db.query<any>("SELECT count(*)::int n FROM pg_proc WHERE proname = 'punch_clock_store_birthdays'")).rows[0].n;
    expect(fn).toBe(0);
    await db.exec(sql);
  });
});
