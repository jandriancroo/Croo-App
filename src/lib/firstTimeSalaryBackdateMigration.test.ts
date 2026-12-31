// @vitest-environment node
// Scheduling & Labor #10 (migration 0175), proved in in-memory PostgreSQL. No live data is touched.
// Starts from the exact live salary functions (src/lib/__fixtures__/salary_live_pre0175.sql, read 2026-12-26).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const LOC = U(100), CLOSED = U(101);
const ADMIN = U(1);
const NEWBIE = U(10), RAISED = U(11), CLOSED_STORE_PERSON = U(12), TOO_EARLY = U(13), DIRECT = U(14);
const LIVE = readFileSync('src/lib/__fixtures__/salary_live_pre0175.sql', 'utf8');
const MIGRATION = readFileSync('drizzle/migrations/0175_first_time_salary_backdate.sql', 'utf8');
let db: PGlite;

const q = async <T = any>(sql: string, p: any[] = []) => (await db.query<T>(sql, p)).rows;
async function asAdmin() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '{"sub":"${ADMIN}","role":"authenticated"}', false); SET ROLE authenticated;`);
}
async function asOwner() { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`); }
const day = async (n: number) => (await q(`SELECT (current_date + ${n})::text AS d`))[0].d as string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TABLE profiles(id uuid PRIMARY KEY, is_active boolean DEFAULT true, deleted_at timestamptz, hourly_wage numeric DEFAULT 15.00);
    CREATE TABLE location_settings(location_id uuid, timezone text);
    CREATE TABLE location_hours(location_id uuid, day_of_week int, close_time time);
    CREATE TABLE labor_rules(location_id uuid, pay_period_type text NOT NULL DEFAULT 'biweekly', pay_period_start_date date);
    CREATE TABLE pay_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid, start_date date, end_date date, status text);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE employee_salary(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, location_id uuid NOT NULL,
      weekly_salary numeric NOT NULL, effective_from date NOT NULL, effective_to date, ended_by_deactivation boolean NOT NULL DEFAULT false,
      created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE employee_salary_split(salary_id uuid NOT NULL REFERENCES employee_salary(id) ON DELETE CASCADE, location_id uuid NOT NULL,
      percentage numeric NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (salary_id, location_id));
    CREATE FUNCTION public._wage_ladder_rank_of(uuid) RETURNS int LANGUAGE sql AS $$ SELECT 5 $$;
    CREATE FUNCTION public._can_view_employee_wage(uuid, uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE FUNCTION public.is_super_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE FUNCTION public.has_location_access(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  `);
  await db.exec(LIVE);
  await db.exec(`
    CREATE TRIGGER trg_employee_salary_guard BEFORE INSERT OR DELETE OR UPDATE ON public.employee_salary FOR EACH ROW EXECUTE FUNCTION _employee_salary_guard();
    CREATE CONSTRAINT TRIGGER trg_employee_salary_has_split AFTER INSERT OR UPDATE OF location_id ON public.employee_salary DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION _employee_salary_split_total_check();
    CREATE TRIGGER trg_employee_salary_split_guard BEFORE INSERT OR DELETE OR UPDATE ON public.employee_salary_split FOR EACH ROW EXECUTE FUNCTION _employee_salary_split_guard();
    CREATE CONSTRAINT TRIGGER trg_employee_salary_split_total AFTER INSERT OR DELETE OR UPDATE ON public.employee_salary_split DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION _employee_salary_split_total_check();
    GRANT SELECT, INSERT, UPDATE, DELETE ON employee_salary, employee_salary_split TO authenticated;
    GRANT EXECUTE ON FUNCTION save_employee_salary(uuid, numeric, date, jsonb) TO authenticated;
  `);
  // Biweekly periods anchored so the current period started 5 days ago.
  const anchor = await day(-5);
  await db.exec(`
    INSERT INTO labor_rules VALUES ('${LOC}', 'biweekly', '${anchor}'), ('${CLOSED}', 'biweekly', '${anchor}');
    INSERT INTO profiles(id) VALUES ('${ADMIN}'), ('${NEWBIE}'), ('${RAISED}'), ('${CLOSED_STORE_PERSON}'), ('${TOO_EARLY}'), ('${DIRECT}');
    INSERT INTO user_locations SELECT p, '${LOC}' FROM unnest(ARRAY['${NEWBIE}','${RAISED}','${TOO_EARLY}','${DIRECT}']::uuid[]) p;
    INSERT INTO user_locations VALUES ('${CLOSED_STORE_PERSON}', '${CLOSED}');
  `);
  const end = await day(8);
  await db.exec(`INSERT INTO pay_periods(location_id, start_date, end_date, status) VALUES ('${CLOSED}', '${anchor}', '${end}', 'closed')`);
  // RAISED already has a salary that started earlier.
  await db.exec(`SET app.employee_salary_internal = 'on';
    INSERT INTO employee_salary(id, user_id, location_id, weekly_salary, effective_from) VALUES ('${U(500)}', '${RAISED}', '${LOC}', 900, '${await day(-30)}');
    INSERT INTO employee_salary_split VALUES ('${U(500)}', '${LOC}', 100);
    RESET app.employee_salary_internal;`);
  await db.exec(MIGRATION);
});

const save = (user: string, from: string, loc = LOC) =>
  q(`SELECT public.save_employee_salary($1::uuid, 1000, $2::date, $3::jsonb) AS id`, [user, from, JSON.stringify([{ location_id: loc, percentage: 100 }])]);

describe('first-time salary backdating (#10, migration 0175)', () => {
  it('lets a first-time salary start on the first day of the current open pay period, with its store split', async () => {
    await asAdmin();
    const start = await day(-5);
    await save(NEWBIE, start);
    await asOwner();
    const rows = await q(`SELECT effective_from::text AS f FROM employee_salary WHERE user_id = $1`, [NEWBIE]);
    expect(rows).toEqual([{ f: start }]);
    const splits = await q(`SELECT count(*)::int AS n FROM employee_salary_split sp JOIN employee_salary s ON s.id = sp.salary_id WHERE s.user_id = $1`, [NEWBIE]);
    expect(splits[0].n).toBe(1);
  });

  it('refuses a first-time start before the current pay period', async () => {
    await asAdmin();
    await expect(save(TOO_EARLY, await day(-6))).rejects.toThrow(/no earlier than/);
  });

  it('keeps raises today or later', async () => {
    await asAdmin();
    await expect(save(RAISED, await day(-1))).rejects.toThrow(/today or later/);
    await save(RAISED, await day(0));
  });

  it('refuses backdating when the current pay period is closed', async () => {
    await asAdmin();
    await expect(save(CLOSED_STORE_PERSON, await day(-2), CLOSED)).rejects.toThrow(/closed/);
    await save(CLOSED_STORE_PERSON, await day(0), CLOSED);
  });

  it('still blocks a direct past insert that does not go through the save', async () => {
    await asOwner();
    await expect(db.exec(`INSERT INTO employee_salary(user_id, location_id, weekly_salary, effective_from) VALUES ('${DIRECT}', '${LOC}', 800, current_date - 2)`))
      .rejects.toThrow(/today or later/);
  });

  it('reports the earliest allowed date to the screen', async () => {
    await asAdmin();
    const [b] = await q(`SELECT public.salary_start_bounds($1::uuid, ARRAY[$2::uuid]) AS b`, [DIRECT, LOC]);
    expect(b.b.first_time).toBe(true);
    expect(b.b.earliest).toBe(await day(-5));
    const [r] = await q(`SELECT public.salary_start_bounds($1::uuid, ARRAY[$2::uuid]) AS b`, [RAISED, LOC]);
    expect(r.b.first_time).toBe(false);
    expect(r.b.earliest).toBe(await day(0));
  });

  it('keeps the $15.00 default for blank wages', async () => {
    await asOwner();
    const [c] = await q(`SELECT column_default FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'hourly_wage'`);
    expect(c.column_default).toContain('15.00');
  });
});
