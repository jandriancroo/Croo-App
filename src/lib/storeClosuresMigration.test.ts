// @vitest-environment node
// Store Closures (migration 0143), proved in in-memory PostgreSQL. No live data is touched.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { HOLIDAY_KEYS, holidayDate, holidayLabel } from './storeClosures';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const LOC = U(100), LOC2 = U(101), MGR = U(1), MGR2 = U(2), TM = U(3);
const MIGRATION = readFileSync('drizzle/migrations/0143_store_closures.sql', 'utf8');
const UNDO = readFileSync('SHARED_WORKSPACE/undo/0143_store_closures.down.sql', 'utf8');
let db: PGlite;

async function as(role: 'authenticated' | 'anon' | 'service_role', sub?: string) {
  const claims = JSON.stringify({ ...(sub ? { sub } : {}), role });
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '${claims}', false); SET ROLE ${role};`);
}
async function asOwner() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
}
const q = async <T = any>(sql: string, p: any[] = []) => (await db.query<T>(sql, p)).rows;
const closed = async (loc: string, d: string) => (await q<{ c: boolean }>(`SELECT public._is_store_closed($1::uuid, $2::date) AS c`, [loc, d]))[0].c;
const label = async (loc: string, d: string) => (await q<{ l: string | null }>(`SELECT public._store_closure_label($1::uuid, $2::date) AS l`, [loc, d]))[0].l;
/** Fingerprint of the tables 0143 must never touch. */
const untouched = async () => (await q<{ h: string }>(`SELECT
  (SELECT md5(string_agg(location_settings::text, '|' ORDER BY id)) FROM location_settings) || '/' ||
  (SELECT md5(string_agg(payroll_hours::text, '|' ORDER BY id)) FROM payroll_hours) || '/' ||
  (SELECT md5(string_agg(labor_shifts::text, '|' ORDER BY id)) FROM labor_shifts) || '/' ||
  (SELECT md5(string_agg(time_punches::text, '|' ORDER BY id)) FROM time_punches) AS h`))[0].h;
const columnsOf = async () => (await q<{ s: string }>(`SELECT string_agg(table_name || '.' || column_name || ':' || data_type, ',' ORDER BY table_name, ordinal_position) AS s
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('location_settings','payroll_hours','labor_shifts','time_punches','locations')`))[0].s;

let before = '';
let beforeCols = '';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE user_roles(user_id uuid PRIMARY KEY, role text);
    CREATE FUNCTION public.has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      AS $$ SELECT EXISTS (SELECT 1 FROM user_locations WHERE user_id = _user_id AND location_id = _location_id) $$;
    CREATE FUNCTION public.has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id
             AND array_position(ARRAY['team_member','shift_manager','manager','admin','super_admin'], role)
              >= array_position(ARRAY['team_member','shift_manager','manager','admin','super_admin'], _minimum_role)) $$;
    GRANT EXECUTE ON FUNCTION public.has_location_access(uuid, uuid), public.has_role_or_higher(uuid, text) TO authenticated;
    -- Tables 0143 must not touch (same names as live; only the columns we fingerprint).
    CREATE TABLE location_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid UNIQUE, blackout_dates date[] DEFAULT '{}');
    CREATE TABLE payroll_hours(id serial PRIMARY KEY, location_id uuid, user_id uuid, business_date date, hours numeric);
    CREATE TABLE labor_shifts(id serial PRIMARY KEY, location_id uuid, user_id uuid, business_date date, worked_sec int, unpaid_sec int);
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, punch_type text, punch_time timestamptz, location_id uuid);
    INSERT INTO locations VALUES ('${LOC}'), ('${LOC2}');
    INSERT INTO user_locations VALUES ('${MGR}', '${LOC}'), ('${TM}', '${LOC}'), ('${MGR2}', '${LOC2}');
    INSERT INTO user_roles VALUES ('${MGR}', 'manager'), ('${MGR2}', 'manager'), ('${TM}', 'team_member');
    INSERT INTO location_settings(location_id, blackout_dates) VALUES ('${LOC}', ARRAY['2026-12-24','2026-12-31']::date[]);
    INSERT INTO payroll_hours(location_id, user_id, business_date, hours) VALUES ('${LOC}', '${TM}', '2026-11-26', 7.5), ('${LOC}', '${TM}', '2026-12-25', 6);
    INSERT INTO labor_shifts(location_id, user_id, business_date, worked_sec, unpaid_sec) VALUES ('${LOC}', '${TM}', '2026-11-26', 27000, 1800);
    INSERT INTO time_punches(user_id, punch_type, punch_time, location_id) VALUES ('${TM}', 'clock_in', '2026-11-26T16:00:00Z', '${LOC}');
  `);
  before = await untouched();
  beforeCols = await columnsOf();
  await db.exec(MIGRATION);
});

describe('0143 store closures migration', () => {
  it('is idempotent (runs again cleanly) and starts empty', async () => {
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    expect((await q(`SELECT 1 FROM location_closures`)).length).toBe(0);
    expect((await q(`SELECT 1 FROM location_holiday_closures`)).length).toBe(0);
    expect(await closed(LOC, '2026-11-26')).toBe(false);
    expect(await closed(LOC, '2026-12-25')).toBe(false);
  });

  it('SQL holiday dates match the TS calculator for all 8 holidays, 2026-2040', async () => {
    for (let y = 2026; y <= 2040; y++) {
      for (const key of HOLIDAY_KEYS) {
        const [r] = await q<{ d: string }>(`SELECT public._store_holiday_date($1, $2)::text AS d`, [key, y]);
        expect(`${key} ${y} ${r.d}`).toBe(`${key} ${y} ${holidayDate(key, y)}`);
      }
    }
  });

  it('known dates: Easter, Thanksgiving, Memorial Day, Labor Day', async () => {
    const d = async (k: string, y: number) => (await q<{ d: string }>(`SELECT public._store_holiday_date($1, $2)::text AS d`, [k, y]))[0].d;
    expect(await d('easter_sunday', 2026)).toBe('2026-04-05');
    expect(await d('easter_sunday', 2027)).toBe('2027-03-28');
    expect(await d('easter_sunday', 2028)).toBe('2028-04-16');
    expect(await d('thanksgiving', 2026)).toBe('2026-11-26');
    expect(await d('thanksgiving', 2027)).toBe('2027-11-25');
    expect(await d('thanksgiving', 2028)).toBe('2028-11-23');
    expect(await d('memorial_day', 2026)).toBe('2026-05-25');
    expect(await d('memorial_day', 2027)).toBe('2027-05-31');
    expect(await d('labor_day', 2026)).toBe('2026-09-07');
    expect(await d('labor_day', 2028)).toBe('2028-09-04');
    expect(await d('nope', 2026)).toBe(null);
  });

  it('ticked holidays close their store on the computed date every year; other store stays open', async () => {
    await asOwner();
    for (const key of HOLIDAY_KEYS) await db.exec(`INSERT INTO location_holiday_closures(location_id, holiday_key) VALUES ('${LOC}', '${key}')`);
    for (const y of [2026, 2027, 2028]) {
      for (const key of HOLIDAY_KEYS) {
        const date = holidayDate(key, y);
        expect(await closed(LOC, date)).toBe(true);
        expect(await label(LOC, date)).toBe(holidayLabel(key));
        expect(await closed(LOC2, date)).toBe(false);
      }
    }
    expect(await closed(LOC, '2026-11-27')).toBe(false);
    expect(await closed(LOC, '2027-04-05')).toBe(false); // 2026's Easter date, not 2027's
    await db.exec(`DELETE FROM location_holiday_closures`);
    expect(await closed(LOC, '2026-11-26')).toBe(false);
  });

  it('one-off closures: note or "Store Closed", one per store+date, full-day only', async () => {
    await asOwner();
    await db.exec(`INSERT INTO location_closures(location_id, closure_date, label) VALUES ('${LOC}', '2027-02-02', 'Remodel'), ('${LOC}', '2027-02-03', NULL)`);
    expect(await label(LOC, '2027-02-02')).toBe('Remodel');
    expect(await label(LOC, '2027-02-03')).toBe('Store Closed');
    expect(await closed(LOC, '2027-02-04')).toBe(false);
    expect(await closed(LOC2, '2027-02-02')).toBe(false);
    await expect(db.exec(`INSERT INTO location_closures(location_id, closure_date) VALUES ('${LOC}', '2027-02-02')`)).rejects.toThrow(/duplicate|unique/i);
    await expect(db.exec(`INSERT INTO location_holiday_closures(location_id, holiday_key) VALUES ('${LOC}', 'halloween')`)).rejects.toThrow(/check/i);
    expect(await closed(null as any, '2027-02-02')).toBe(false);
    await db.exec(`DELETE FROM location_closures`);
  });

  it('RLS: managers add/remove at their own store; team members read only; other stores invisible; anon nothing', async () => {
    await as('authenticated', MGR);
    await db.exec(`INSERT INTO location_closures(location_id, closure_date, label) VALUES ('${LOC}', '2027-07-05', 'Day after 4th')`);
    await db.exec(`INSERT INTO location_holiday_closures(location_id, holiday_key) VALUES ('${LOC}', 'christmas_day')`);
    expect((await q(`SELECT created_by FROM location_closures`))[0].created_by).toBe(MGR);
    await expect(db.exec(`INSERT INTO location_closures(location_id, closure_date) VALUES ('${LOC2}', '2027-07-06')`)).rejects.toThrow(/row-level security/i);

    await as('authenticated', TM);
    expect((await q(`SELECT 1 FROM location_closures`)).length).toBe(1);
    expect(await closed(LOC, '2026-12-25')).toBe(true);
    await expect(db.exec(`INSERT INTO location_closures(location_id, closure_date) VALUES ('${LOC}', '2027-07-07')`)).rejects.toThrow(/row-level security/i);
    await db.exec(`DELETE FROM location_closures`); // silently matches nothing for a team member
    await as('authenticated', MGR2);
    expect((await q(`SELECT 1 FROM location_closures`)).length).toBe(0);
    expect(await closed(LOC, '2026-12-25')).toBe(false); // can't see the other store's settings

    await as('anon');
    await expect(q(`SELECT 1 FROM location_closures`)).rejects.toThrow(/permission denied/i);

    await as('service_role');
    expect(await closed(LOC, '2027-07-05')).toBe(true);
    expect((await q(`SELECT 1 FROM location_closures`)).length).toBe(1);

    await as('authenticated', MGR);
    await db.exec(`DELETE FROM location_closures; DELETE FROM location_holiday_closures`);
    await asOwner();
    expect((await q(`SELECT 1 FROM location_closures`)).length).toBe(0);
    expect((await q(`SELECT 1 FROM location_holiday_closures`)).length).toBe(0);
  });

  it('blackout_dates, payroll_hours, labor_shifts and time_punches are untouched (data and columns)', async () => {
    await asOwner();
    expect(await untouched()).toBe(before);
    expect(await columnsOf()).toBe(beforeCols);
    const [ls] = await q(`SELECT blackout_dates::text AS b FROM location_settings`);
    expect(ls.b).toBe('{2026-12-24,2026-12-31}');
  });

  it('undo SQL removes everything 0143 added and leaves the rest as it was', async () => {
    await asOwner();
    await db.exec(UNDO);
    await db.exec(UNDO); // safe to run twice
    const left = await q(`SELECT 1 FROM pg_proc WHERE proname IN ('_is_store_closed','_store_closure_label','_store_holiday_date')
      UNION ALL SELECT 1 FROM pg_class WHERE relname IN ('location_closures','location_holiday_closures')`);
    expect(left.length).toBe(0);
    expect(await untouched()).toBe(before);
    expect(await columnsOf()).toBe(beforeCols);
    await db.exec(MIGRATION); // and it can be re-applied after an undo
    expect(await closed(LOC, '2026-11-26')).toBe(false);
  });
});
