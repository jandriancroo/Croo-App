// @vitest-environment node
// Salary Update (migration 0144), proved in in-memory PostgreSQL. No live data is touched.
// The 5 server labor functions 0144 replaces are installed first from their exact live definitions
// (src/lib/__fixtures__/*_pre0144.sql, read 2026-12-11), so "no salary rows" is checked as the same numbers as before.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const LOC = U(100), LOC6 = U(101), LOCT = U(102), LOCX = U(103);
const GM = U(1), GM6 = U(2), TM = U(3), ADMIN = U(4), MGR = U(5), SM = U(6), ADMINX = U(7), TM2 = U(8);
// v2: split + wage ladder people (all at LOC unless noted). MULTI works at LOC, LOC6 and LOCT.
const MULTI = U(20), SHM = U(21), ADMIN2 = U(22), OA = U(23), OA2 = U(24), GENM = U(25), BRAND = U(26), FBC = U(27), SUPER = U(28), OAX = U(29);
const TODAY = '2026-11-09'; // a Monday in the past, so pace math never depends on the wall clock
let D1 = '', D2 = ''; // scorecard days: fill_labor_pace_scorecard only looks at the last 14 days of the real calendar
const FX = (n: string) => readFileSync(`src/lib/__fixtures__/${n}`, 'utf8');
const PRE = ['store_labor', 'labor_pace_core', 'labor_scheduled_labor', 'fill_labor_pace_scorecard', 'schedule_week_labor_check'];
const PRE_WAGE = ['get_current_wage', 'get_current_wages_batch']; // live bodies read 2026-12-12
const MIGRATION = readFileSync('drizzle/migrations/0144_employee_salary.sql', 'utf8');
const UNDO = readFileSync('SHARED_WORKSPACE/undo/0144_employee_salary.down.sql', 'utf8');
const CLOSURES = readFileSync('drizzle/migrations/0143_store_closures.sql', 'utf8');
let db: PGlite;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
async function as(role: 'authenticated' | 'anon' | 'service_role', sub?: string) {
  const claims = JSON.stringify({ ...(sub ? { sub } : {}), role });
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '${claims}', false); SET ROLE ${role};`);
}
async function asOwner() { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`); }
async function setToday(d: string) { await db.exec(`SELECT set_config('test.today', '${d}', false)`); }
const q = async <T = any>(sql: string, p: any[] = []) => (await db.query<T>(sql, p)).rows;
const num = (v: any) => (v == null ? null : Number(v));
const salary = async (loc: string, d: string) => num((await q(`SELECT public._salary_labor_for_date($1::uuid, $2::date) AS v`, [loc, d]))[0].v);
const storeLabor = async (loc: string, d: string, live = false) =>
  (await q(`SELECT source, hours, cost, net_sales, labor_pct, is_live FROM public._store_labor($1::uuid, $2::date, $3)`, [loc, d, live]))[0];
const sched = async (loc: string, d: string) => (await q(`SELECT dollars, pct FROM public._labor_scheduled_labor($1::uuid, $2::date)`, [loc, d]))[0];
const pace = async (loc: string, d: string) => {
  const [r] = await q<{ j: any }>(`SELECT public._labor_pace_core($1::uuid, $2::date, false) AS j`, [loc, d]);
  const { computed_at, as_of, ...rest } = r.j; // wall-clock stamps
  return rest;
};
const weekCheck = async (sid: string) => (await q<{ j: any }>(`SELECT public._schedule_week_labor_check($1::uuid) AS j`, [sid]))[0].j;
/** Everything 0144 must never change: punches, pairing output, payroll tables, cache rows, wages. */
const untouched = async () => (await q<{ h: string }>(`SELECT
  coalesce((SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM payroll_hours t), '-') || '/' ||
  coalesce((SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM labor_shifts t), '-') || '/' ||
  coalesce((SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM time_punches t), '-') || '/' ||
  coalesce((SELECT md5(string_agg(t::text, '|' ORDER BY location_id, labor_date)) FROM labor_cache t), '-') || '/' ||
  coalesce((SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM wage_history t), '-') AS h`))[0].h;
const procSrc = async (name: string) => (await q<{ m: string }>(`SELECT md5(prosrc) AS m FROM pg_proc WHERE proname = $1`, [name]))[0]?.m;
const sid = { LOC: U(900), LOC6: U(901) };

/** Every server number 0144 touches, for zero-diff comparisons. */
async function snapshot() {
  await as('service_role');
  const out: Record<string, any> = {};
  for (const loc of [LOC, LOC6, LOCT]) {
    for (const d of [addDays(TODAY, -3), addDays(TODAY, -1), TODAY, addDays(TODAY, 2)]) {
      out[`store ${loc} ${d}`] = await storeLabor(loc, d, false);
      out[`storeLive ${loc} ${d}`] = await storeLabor(loc, d, true);
      out[`sched ${loc} ${d}`] = await sched(loc, d);
    }
    out[`pace ${loc} today`] = await pace(loc, TODAY);
    out[`pace ${loc} future`] = await pace(loc, addDays(TODAY, 2));
  }
  out.week = await weekCheck(sid.LOC);
  out.week6 = await weekCheck(sid.LOC6);
  await asOwner();
  out.scorecard = await fillScorecard();
  out.scorecardRows = await q(`SELECT location_id, business_date, final_sales, final_labor_dollars, actual_pct, scheduled_miss, filled_at IS NOT NULL AS filled FROM labor_pace_scorecard ORDER BY location_id, business_date`);
  return JSON.parse(JSON.stringify(out));
}
/** Re-fill the scorecard as of the real calendar (store business day = real today). */
async function fillScorecard() {
  await asOwner();
  await db.exec(`UPDATE labor_pace_scorecard SET filled_at = NULL, final_labor_dollars = NULL, actual_pct = NULL`);
  const real = (await q(`SELECT current_date::text AS d`))[0].d;
  await setToday(real);
  const n = (await q(`SELECT public.fill_labor_pace_scorecard() AS n`))[0].n;
  await setToday(TODAY);
  return n;
}


// payroll_hours zero-diff fixture: store LOCP (org ORG1), CA-style rules, mid-period wage changes, PTO, an open
// shift, a resolved-to-zero shift, a missing wage, a $0 wage, a salaried person, and every ladder rank.
const LOCP = U(104), ORG1 = U(200), ORG2 = U(201);
const P_TM = U(40), P_SHM = U(41), P_MGR2 = U(42), P_ADM2 = U(43), P_OA2 = U(44), P_SUP = U(45), P_NOWAGE = U(46), P_ZERO = U(47), P_SAL = U(48);
const C_MGR = U(50), C_ADM = U(51), C_OA = U(52);
const PSTART = addDays(TODAY, -6), PEND = TODAY; // Tue 2026-11-03 .. Mon 2026-11-09 (workweek Monday)
const PAY_CALLERS = [C_MGR, C_ADM, C_OA, SUPER];
const payrollBefore: Record<string, any[]> = {};
const lsRow = (u: string, d: string, h: number, wage: number | null, extra = '') => {
  const ci = `${d}T09:00:00Z`;
  const co = new Date(Date.parse(ci) + h * 36e5).toISOString();
  return extra === 'open'
    ? `('${LOCP}', '${u}', '${d}', '${ci}', NULL, '${co}', ${h}, ${wage ?? 'NULL'}, false, true)`
    : `('${LOCP}', '${u}', '${d}', '${ci}', '${co}', NULL, ${h}, ${wage ?? 'NULL'}, ${extra === 'zero'}, false)`;
};
const PD = (n: number) => addDays(TODAY, n);
const PAY_PEOPLE = [P_TM, P_SHM, P_MGR2, P_ADM2, P_OA2, P_SUP, P_NOWAGE, P_ZERO, P_SAL, C_MGR, C_ADM, C_OA];
const PAYROLL_PEOPLE = `
  INSERT INTO profiles(id, full_name, hourly_wage) VALUES ('${P_TM}', 'Pat Team', 17), ('${P_SHM}', 'Pia Shift', NULL), ('${P_MGR2}', 'Perry Manager', NULL),
    ('${P_ADM2}', 'Pam Admin', NULL), ('${P_OA2}', 'Paz Org', NULL), ('${P_SUP}', 'Pel Super', NULL), ('${P_NOWAGE}', 'Pip NoWage', NULL),
    ('${P_ZERO}', 'Poe Owner', NULL), ('${P_SAL}', 'Pax Salary', NULL), ('${C_MGR}', 'Cam Manager', NULL), ('${C_ADM}', 'Cal Admin', NULL),
    ('${C_OA}', 'Cyd Org', NULL);
  INSERT INTO user_roles VALUES ('${P_TM}', 'team_member'), ('${P_SHM}', 'shift_manager'), ('${P_MGR2}', 'manager'), ('${P_ADM2}', 'admin'),
    ('${P_OA2}', 'org_admin'), ('${P_SUP}', 'super_admin'), ('${P_NOWAGE}', 'team_member'), ('${P_ZERO}', 'team_member'), ('${P_SAL}', 'manager'),
    ('${C_MGR}', 'manager'), ('${C_ADM}', 'admin'), ('${C_OA}', 'org_admin');
  INSERT INTO user_locations(user_id, location_id) SELECT u, '${LOCP}' FROM unnest(ARRAY['${P_TM}', '${P_SHM}', '${P_MGR2}', '${P_ADM2}', '${P_OA2}',
    '${P_SUP}', '${P_NOWAGE}', '${P_ZERO}', '${P_SAL}', '${C_MGR}', '${C_ADM}', '${C_OA}']::uuid[]) u;
  INSERT INTO organization_members VALUES ('${C_OA}', '${ORG1}', 'admin');
  -- Fallback wages (used when a shift row has no wage): P_MGR2 gets a raise mid-period; P_ZERO is a $0 owner; P_NOWAGE has none.
  INSERT INTO wage_history(user_id, hourly_wage, effective_date) VALUES
    ('${P_TM}', 18, '2026-01-01'), ('${P_SHM}', 19, '2026-01-01'), ('${P_MGR2}', 24, '2026-01-01'), ('${P_MGR2}', 25, '${PD(-4)}'),
    ('${P_ADM2}', 42, '2026-01-01'), ('${P_OA2}', 53, '2026-01-01'), ('${P_SUP}', 72, '2026-01-01'), ('${P_ZERO}', 0, '2026-01-01'),
    ('${P_SAL}', 35, '2026-01-01'), ('${C_ADM}', 44, '2026-01-01');
`;
/** The payroll people exist only while a payroll test runs, so every other test sees the same world as before. */
async function addPayrollPeople() { await asOwner(); await db.exec(PAYROLL_PEOPLE); }
async function dropPayrollPeople() {
  await asOwner();
  const ids = PAY_PEOPLE.map((u) => `'${u}'`).join(', ');
  const hasSalary = (await q(`SELECT to_regclass('public.employee_salary') IS NOT NULL AS e`))[0].e;
  if (hasSalary) await db.exec(`SET app.employee_salary_internal = 'on'; DELETE FROM employee_salary WHERE user_id IN (${ids}); RESET app.employee_salary_internal;`);
  await db.exec(`
    DELETE FROM wage_history WHERE user_id IN (${ids}); DELETE FROM user_roles WHERE user_id IN (${ids});
    DELETE FROM user_locations WHERE user_id IN (${ids}); DELETE FROM organization_members WHERE user_id IN (${ids}); DELETE FROM profiles WHERE id IN (${ids});`);
}
const PAYROLL_FIXTURE = `
  INSERT INTO labor_rules(location_id, daily_overtime_threshold, daily_double_time_threshold, seventh_day_rule) VALUES ('${LOCP}', 8, 12, true);
${PAYROLL_PEOPLE}
  INSERT INTO ls_rows VALUES
    ${lsRow(P_TM, PD(-7), 8, 18)}, ${lsRow(P_TM, PD(-7), 3, 18, 'zero')},
    ${lsRow(P_TM, PD(-6), 9.5, 18)}, ${lsRow(P_TM, PD(-5), 9.5, 18)}, ${lsRow(P_TM, PD(-4), 9.5, 18.5)}, ${lsRow(P_TM, PD(-3), 13, 18.5)},
    ${lsRow(P_TM, PD(-2), 9.5, 18.5)}, ${lsRow(P_TM, PD(-1), 6, 18.5)},
    ${lsRow(P_SHM, PD(-5), 6, null)}, ${lsRow(P_SHM, PD(-4), 6, null)},
    ${lsRow(P_MGR2, PD(-6), 10, null)}, ${lsRow(P_MGR2, PD(-5), 10, null)}, ${lsRow(P_MGR2, PD(-4), 10, null)}, ${lsRow(P_MGR2, PD(-3), 10, null)}, ${lsRow(P_MGR2, PD(-2), 10, null)},
    ${lsRow(P_ADM2, PD(-4), 8, 42)}, ${lsRow(P_ADM2, PD(-3), 8, 42, 'open')},
    ${lsRow(P_OA2, PD(-2), 8, null)}, ${lsRow(P_SUP, PD(-1), 5, null)}, ${lsRow(P_NOWAGE, PD(-2), 4, null)}, ${lsRow(P_ZERO, PD(-3), 7, null)},
    ${lsRow(P_SAL, PD(0), 8, null)}, ${lsRow(C_MGR, PD(-5), 8, 27)}, ${lsRow(C_ADM, PD(-1), 6, null)};
  INSERT INTO availability_requests VALUES ('${P_SHM}', '${LOCP}', 'approved', 'paid', 8, '${PD(-3)}'),
    ('${P_TM}', '${LOCP}', 'approved', 'vacation', 4, '${PD(-3)}'), ('${P_MGR2}', '${LOCP}', 'pending', 'paid', 8, '${PD(-2)}'),
    ('${P_OA2}', '${LOCP}', 'approved', 'sick', 6, '${PD(-1)}');
`;
/** payroll_hours as one caller, row for row (sorted by person), numbers as text so nothing is rounded away. */
async function payrollRows(caller: string) {
  await as('authenticated', caller);
  try {
    const rows = await q(`SELECT user_id, full_name, wage::text AS wage, wage_missing, regular_hours::text AS regular_hours, ot_hours::text AS ot_hours,
      dt_hours::text AS dt_hours, pto_hours::text AS pto_hours, total_paid_hours::text AS total_paid_hours, open_shift_count, weeks::text AS weeks
      FROM public.payroll_hours($1::uuid, $2::date, $3::date) ORDER BY user_id`, [LOCP, PSTART, PEND]);
    return JSON.parse(JSON.stringify(rows));
  } finally { await asOwner(); }
}

let before: any;
let beforeHash = '';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TYPE app_role AS ENUM ('admin','manager','team_member','general_manager','shift_manager','super_admin','org_admin','brand_admin','fbc','shift_manager_in_training','scheduling_manager');
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text, nickname text, is_active boolean DEFAULT true, hourly_wage numeric);
    CREATE TABLE user_locations(user_id uuid, location_id uuid, id uuid DEFAULT gen_random_uuid(), created_at timestamptz DEFAULT now());
    CREATE TABLE user_roles(user_id uuid, role text, PRIMARY KEY (user_id, role));
    CREATE TABLE location_hours(location_id uuid, day_of_week int, is_closed boolean NOT NULL DEFAULT false);
    CREATE TABLE labor_rules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid UNIQUE, created_at timestamptz DEFAULT now(),
      workweek_start_dow smallint NOT NULL DEFAULT 1, daily_overtime_threshold numeric, weekly_overtime_threshold numeric);
    CREATE TABLE location_settings(location_id uuid PRIMARY KEY, timezone text DEFAULT 'UTC', labor_percentage_target numeric);
    CREATE TABLE wage_history(id serial PRIMARY KEY, user_id uuid, hourly_wage numeric, effective_date date, created_at timestamptz DEFAULT now());
    ALTER TABLE wage_history ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON wage_history, profiles, user_locations, user_roles TO authenticated;
    CREATE TABLE sales_cache(id serial PRIMARY KEY, location_id uuid, sale_date date, net_sales numeric, fetched_at timestamptz DEFAULT now(),
      hourly_data jsonb, pace_adjusted_projection numeric, pace_calculated_at timestamptz,
      override_projection numeric, living_projection numeric, initial_projection numeric);
    CREATE TABLE labor_cache(location_id uuid, labor_date date, source text, labor_hours numeric, labor_cost numeric, fetched_at timestamptz DEFAULT now(), is_stale boolean DEFAULT false);
    CREATE TABLE schedules(id uuid PRIMARY KEY, location_id uuid, week_start_date date);
    CREATE TABLE shift_templates(id uuid PRIMARY KEY, position text);
    CREATE TABLE scheduled_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), schedule_id uuid, user_id uuid, shift_date date,
      start_time time, end_time time, is_time_off boolean, is_phantom boolean, is_coverage_only boolean, template_id uuid);
    CREATE TABLE labor_smart_close_settings(location_id uuid PRIMARY KEY, enabled boolean, use_position boolean);
    CREATE TABLE labor_pace_scorecard(location_id uuid, business_date date, checkpoint text, filled_at timestamptz,
      final_sales numeric, final_labor_dollars numeric, actual_pct numeric, scheduled_pct numeric, scheduled_miss numeric,
      plain_pct numeric, plain_miss numeric, smart_pct numeric, smart_miss numeric, pos_pct numeric, pos_miss numeric, closers jsonb DEFAULT '[]');
    CREATE TABLE labor_shift_outcomes(location_id uuid, business_date date, user_id uuid, scheduled_end timestamptz, actual_out timestamptz);
    -- Never touched by 0144 (fingerprinted).
    CREATE TABLE payroll_hours(id serial PRIMARY KEY, location_id uuid, user_id uuid, business_date date, hours numeric);
    CREATE TABLE labor_shifts(id serial PRIMARY KEY, location_id uuid, user_id uuid, business_date date, worked_sec int, unpaid_sec int);
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, punch_type text, punch_time timestamptz, location_id uuid);
    -- Stand-in for _labor_pair_shifts output (the real one is never changed by 0144): paid seconds per person per store-day.
    CREATE TABLE pair_stub(location_id uuid, business_date date, user_id uuid, worked_sec numeric, unpaid_sec numeric DEFAULT 0);
    CREATE TABLE src_stub(location_id uuid PRIMARY KEY, src text);

    CREATE FUNCTION is_super_admin(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'super_admin') $$;
    CREATE FUNCTION has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      AS $$ SELECT is_super_admin(_user_id) OR EXISTS (SELECT 1 FROM user_locations WHERE user_id = _user_id AND location_id = _location_id) $$;
    -- has_role_or_higher / get_user_role: live definitions (2026-12-12).
    CREATE FUNCTION has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role::text = ANY(
        CASE _minimum_role
          WHEN 'team_member' THEN ARRAY['team_member', 'shift_manager_in_training', 'shift_manager', 'manager', 'general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'shift_manager_in_training' THEN ARRAY['shift_manager_in_training', 'shift_manager', 'manager', 'general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'shift_manager' THEN ARRAY['shift_manager_in_training', 'shift_manager', 'manager', 'general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'manager' THEN ARRAY['manager', 'general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'general_manager' THEN ARRAY['general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'admin' THEN ARRAY['admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'org_admin' THEN ARRAY['org_admin', 'fbc', 'brand_admin', 'super_admin']
          WHEN 'fbc' THEN ARRAY['fbc', 'brand_admin', 'super_admin']
          WHEN 'brand_admin' THEN ARRAY['brand_admin', 'super_admin']
          WHEN 'super_admin' THEN ARRAY['super_admin']
          ELSE ARRAY[]::text[] END)) $$;
    CREATE FUNCTION get_user_role(_user_id uuid) RETURNS app_role LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT role::app_role FROM public.user_roles WHERE user_id = _user_id
       ORDER BY CASE role WHEN 'super_admin' THEN 0 WHEN 'brand_admin' THEN 1 WHEN 'org_admin' THEN 2 WHEN 'admin' THEN 3
         WHEN 'manager' THEN 4 WHEN 'general_manager' THEN 4 WHEN 'shift_manager' THEN 5 WHEN 'shift_manager_in_training' THEN 6
         WHEN 'scheduling_manager' THEN 7 WHEN 'team_member' THEN 8 END LIMIT 1 $$;
    CREATE FUNCTION has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      AS $$ SELECT has_role_or_higher(_user_id, _role::text) $$;
    CREATE FUNCTION has_brand_access_via_location(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION _org_role_permission_enabled(uuid, text, text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION punch_device_location(uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION labor_source_for(_location_id uuid) RETURNS text LANGUAGE sql STABLE
      AS $$ SELECT coalesce((SELECT src FROM src_stub WHERE location_id = _location_id), 'punch_clock') $$;
    CREATE FUNCTION labor_new_rule_start() RETURNS date LANGUAGE sql STABLE AS $$ SELECT DATE '2026-09-26' $$;
    CREATE FUNCTION business_date(_location_id uuid, _at timestamptz DEFAULT now()) RETURNS date LANGUAGE sql STABLE
      AS $$ SELECT current_setting('test.today')::date $$;
    CREATE FUNCTION business_day_window(_location_id uuid, _date date) RETURNS TABLE(start_at timestamptz, end_at timestamptz)
      LANGUAGE sql STABLE AS $$ SELECT (_date::timestamp AT TIME ZONE 'UTC'), ((_date + 1)::timestamp AT TIME ZONE 'UTC') $$;
    CREATE FUNCTION _legacy_labor_totals_for_date(uuid, date, boolean) RETURNS TABLE(hours numeric, cost numeric) LANGUAGE sql STABLE AS $$ SELECT NULL::numeric, NULL::numeric $$;
    CREATE FUNCTION _labor_ot_rule(_location_id uuid, _date date) RETURNS TABLE(active boolean, ot_thr numeric, dt_thr numeric, ot_mult numeric, dt_mult numeric)
      LANGUAGE sql STABLE AS $$ SELECT false, 0::numeric, 0::numeric, 1.5, 2.0 $$;
    CREATE FUNCTION _labor_pair_shifts(_location_id uuid, _date date, _live boolean, _new_rule boolean DEFAULT NULL, _meal boolean DEFAULT NULL)
      RETURNS TABLE(user_id uuid, worked_sec numeric, unpaid_sec numeric, missing_clock_out boolean, open_shift_live boolean, unclosed_break_count int)
      LANGUAGE sql STABLE AS $$ SELECT p.user_id, p.worked_sec, p.unpaid_sec, false, false, 0 FROM pair_stub p WHERE p.location_id = _location_id AND p.business_date = _date $$;
    CREATE FUNCTION _labor_pace_pairs(_location_id uuid, _date date, _src text)
      RETURNS TABLE(user_id uuid, clock_in timestamptz, clock_out timestamptz, is_open boolean, shift_id uuid, est_end timestamptz, on_break boolean, worked_sec numeric, taken_unpaid_sec numeric)
      LANGUAGE sql STABLE AS $$ SELECT p.user_id, (_date + time '09:00') AT TIME ZONE 'UTC', (_date + time '09:00') AT TIME ZONE 'UTC' + make_interval(secs => p.worked_sec::float8),
               false, NULL::uuid, NULL::timestamptz, false, p.worked_sec, 0::numeric FROM pair_stub p WHERE _src IS NOT NULL AND p.location_id = _location_id AND p.business_date = _date $$;
    CREATE FUNCTION _resolve_goal(_location_id uuid, _date date) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 2000::numeric $$;
    CREATE FUNCTION _labor_pace_break_owed_sec(_location_id uuid, _gross numeric) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
    CREATE FUNCTION sales_pace_today(jsonb, numeric, numeric, timestamptz, int, int, timestamptz) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT NULL::numeric $$;
    CREATE FUNCTION _labor_close_at(uuid, date, text) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT NULL::timestamptz $$;
    CREATE FUNCTION _labor_sales_band(numeric) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
    CREATE FUNCTION _labor_close_predict_min(uuid, uuid, int, text, text, date, boolean) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT NULL::numeric $$;
    CREATE FUNCTION _labor_pace_template_end(uuid, date, timestamptz, text) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT NULL::timestamptz $$;
    CREATE FUNCTION _labor_goals_resolve(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"weekly": 25}'::jsonb $$;
    CREATE FUNCTION labor_goal_pct(uuid, date) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 25::numeric $$;
    CREATE FUNCTION store_blended_rate(uuid, date) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 17::numeric $$;
    CREATE FUNCTION scheduled_paid_hours(_s time, _e time, _r jsonb) RETURNS numeric LANGUAGE sql IMMUTABLE
      AS $$ SELECT extract(epoch FROM (_e - _s + CASE WHEN _e <= _s THEN interval '24 hours' ELSE interval '0' END)) / 3600 $$;
  `);
  await setToday(TODAY);
  const real = (await q(`SELECT current_date AS d`))[0].d as Date;
  D1 = addDays(real.toISOString().slice(0, 10), -2);
  D2 = addDays(real.toISOString().slice(0, 10), -4);
  await db.exec(CLOSURES); // 0143 is a prerequisite (live has it)
  await db.exec(FX('labor_helpers_live_20261211.sql'));
  for (const n of PRE) await db.exec(FX(`${n}_pre0144.sql`) + ';');
  for (const n of PRE_WAGE) await db.exec(FX(`${n}_pre0144.sql`) + ';');
  await db.exec(`CREATE POLICY "Admins can view all wage history" ON public.wage_history
    FOR SELECT USING (is_super_admin(auth.uid()) OR has_role(auth.uid(), 'admin'::app_role))`); // live policy

  // Stores: LOC open 7 days; LOC6 closed Sundays; LOCT gets labor from Toast (register labor); LOCX another org's store.
  await db.exec(`
    INSERT INTO locations VALUES ('${LOC}'), ('${LOC6}'), ('${LOCT}'), ('${LOCX}');
    INSERT INTO location_hours VALUES ('${LOC6}', 0, true), ('${LOC6}', 1, false), ('${LOC}', 0, false);
    INSERT INTO src_stub VALUES ('${LOCT}', 'toast');
    INSERT INTO profiles(id, full_name, hourly_wage) VALUES ('${GM}', 'Gina GM', 30), ('${GM6}', 'Sam Six', 25), ('${TM}', 'Tom Team', 20),
      ('${ADMIN}', 'Ada Admin', NULL), ('${MGR}', 'Max Manager', 22), ('${SM}', 'Sue Sched', 18), ('${ADMINX}', 'Xan Admin', NULL), ('${TM2}', 'Tia Toast', 19);
    INSERT INTO wage_history(user_id, hourly_wage, effective_date) VALUES ('${GM}', 30, '2026-01-01'), ('${TM}', 20, '2026-01-01');
    INSERT INTO user_roles VALUES ('${GM}', 'manager'), ('${GM6}', 'manager'), ('${TM}', 'team_member'), ('${ADMIN}', 'admin'),
      ('${MGR}', 'manager'), ('${SM}', 'scheduling_manager'), ('${ADMINX}', 'admin'), ('${TM2}', 'team_member');
    INSERT INTO user_locations VALUES ('${GM}', '${LOC}'), ('${GM}', '${LOC6}'), ('${GM6}', '${LOC6}'), ('${TM}', '${LOC}'),
      ('${ADMIN}', '${LOC}'), ('${ADMIN}', '${LOC6}'), ('${ADMIN}', '${LOCT}'), ('${MGR}', '${LOC}'), ('${SM}', '${LOC}'),
      ('${ADMINX}', '${LOCX}'), ('${TM2}', '${LOCT}'),
      ('${MULTI}', '${LOC}'), ('${MULTI}', '${LOC6}'), ('${MULTI}', '${LOCT}'), ('${SHM}', '${LOC}'), ('${ADMIN2}', '${LOC}'),
      ('${OA}', '${LOC}'), ('${OA}', '${LOC6}'), ('${OA}', '${LOCT}'), ('${OA2}', '${LOC}'), ('${GENM}', '${LOC}'), ('${BRAND}', '${LOC}'),
      ('${FBC}', '${LOC}'), ('${SUPER}', '${LOC}'), ('${OAX}', '${LOCX}');
    INSERT INTO profiles(id, full_name) VALUES ('${MULTI}', 'Mo Multi'), ('${SHM}', 'Shay Shift'), ('${ADMIN2}', 'Abe Admin'),
      ('${OA}', 'Ora Org'), ('${OA2}', 'Oli Org'), ('${GENM}', 'Gus GM'), ('${BRAND}', 'Bea Brand'), ('${FBC}', 'Fay FBC'),
      ('${SUPER}', 'Sid Super'), ('${OAX}', 'Oz Other');
    INSERT INTO user_roles VALUES ('${MULTI}', 'manager'), ('${SHM}', 'shift_manager'), ('${SHM}', 'team_member'), ('${ADMIN2}', 'admin'),
      ('${OA}', 'org_admin'), ('${OA}', 'team_member'), ('${OA2}', 'org_admin'), ('${GENM}', 'general_manager'), ('${BRAND}', 'brand_admin'),
      ('${FBC}', 'fbc'), ('${SUPER}', 'super_admin'), ('${OAX}', 'org_admin');
    -- Everyone's own hourly wage, so each visible / hidden answer is distinguishable from the 15.00 fallback.
    INSERT INTO wage_history(user_id, hourly_wage, effective_date) VALUES
      ('${MGR}', 22, '2026-01-01'), ('${ADMIN}', 40, '2026-01-01'), ('${SM}', 18, '2026-01-01'), ('${MULTI}', 26, '2026-01-01'),
      ('${SHM}', 19.5, '2026-01-01'), ('${ADMIN2}', 41, '2026-01-01'), ('${OA}', 50, '2026-01-01'), ('${OA2}', 51, '2026-01-01'),
      ('${GENM}', 33, '2026-01-01'), ('${BRAND}', 60, '2026-01-01'), ('${FBC}', 45, '2026-01-01'), ('${SUPER}', 70, '2026-01-01'),
      ('${OAX}', 52, '2026-01-01');
    INSERT INTO sales_cache(location_id, sale_date, net_sales) VALUES
      ('${LOC}', '${addDays(TODAY, -1)}', 2000), ('${LOC}', '${TODAY}', 1500), ('${LOC6}', '${addDays(TODAY, -1)}', 1000), ('${LOCT}', '${TODAY}', 900);
    -- Yesterday cached (hourly-only, as labor-service writes it); today and 3 days ago computed from pairs.
    INSERT INTO labor_cache(location_id, labor_date, source, labor_hours, labor_cost) VALUES
      ('${LOC}', '${addDays(TODAY, -1)}', 'punch_clock', 16, 400), ('${LOCT}', '${TODAY}', 'toast', 10, 190), ('${LOCT}', '${addDays(TODAY, -1)}', 'toast', 8, 152);
    -- GM 8h ($30) + TM 8h ($20) at LOC on several days (today, yesterday, 3 days ago).
    INSERT INTO pair_stub(location_id, business_date, user_id, worked_sec) VALUES
      ('${LOC}', '${TODAY}', '${GM}', 28800), ('${LOC}', '${TODAY}', '${TM}', 28800),
      ('${LOC}', '${addDays(TODAY, -1)}', '${GM}', 28800), ('${LOC}', '${addDays(TODAY, -1)}', '${TM}', 28800),
      ('${LOC}', '${addDays(TODAY, -3)}', '${GM}', 28800), ('${LOC}', '${addDays(TODAY, -3)}', '${TM}', 28800),
      ('${LOC}', '${D1}', '${GM}', 28800), ('${LOC}', '${D1}', '${TM}', 28800), ('${LOC}', '${D2}', '${GM}', 28800), ('${LOC}', '${D2}', '${TM}', 28800);
    INSERT INTO sales_cache(location_id, sale_date, net_sales) VALUES ('${LOC}', '${D1}', 1500), ('${LOC}', '${D2}', 2000);
    INSERT INTO schedules VALUES ('${sid.LOC}', '${LOC}', '${TODAY}'), ('${sid.LOC6}', '${LOC6}', '${TODAY}');
    INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, start_time, end_time) VALUES
      ('${sid.LOC}', '${GM}', '${TODAY}', '09:00', '17:00'), ('${sid.LOC}', '${TM}', '${TODAY}', '09:00', '17:00'),
      ('${sid.LOC}', '${GM}', '${addDays(TODAY, 2)}', '09:00', '17:00'), ('${sid.LOC}', '${TM}', '${addDays(TODAY, 2)}', '10:00', '16:00'),
      ('${sid.LOC6}', '${GM6}', '${addDays(TODAY, 1)}', '08:00', '16:00');
    INSERT INTO labor_pace_scorecard(location_id, business_date, checkpoint, scheduled_pct) VALUES
      ('${LOC}', '${D1}', '5 PM', 20), ('${LOC}', '${D2}', '5 PM', 20);
    INSERT INTO payroll_hours(location_id, user_id, business_date, hours) VALUES ('${LOC}', '${GM}', '${addDays(TODAY, -1)}', 8);
    INSERT INTO labor_shifts(location_id, user_id, business_date, worked_sec, unpaid_sec) VALUES ('${LOC}', '${GM}', '${addDays(TODAY, -1)}', 28800, 0);
    INSERT INTO time_punches(user_id, punch_type, punch_time, location_id) VALUES ('${GM}', 'clock_in', '${addDays(TODAY, -1)}T09:00:00Z', '${LOC}');
  `);

  // ── payroll_hours zero-diff fixture (Option A). Its own store LOCP + its own people so no other test moves. ──
  await db.exec(FX('payroll_classify_live.sql'));
  await db.exec(FX('payroll_hours_pre0144.sql'));
  await db.exec(`
    ALTER TABLE locations ADD COLUMN organization_id uuid;
    INSERT INTO locations VALUES ('${LOCP}', '${ORG1}');
    UPDATE locations SET organization_id = CASE WHEN id = '${LOCX}' THEN '${ORG2}'::uuid ELSE '${ORG1}'::uuid END;
    CREATE TABLE organization_members(user_id uuid, organization_id uuid, org_role text);
    CREATE FUNCTION is_org_admin(_user_id uuid, _organization_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
      AS $$ SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = _user_id AND organization_id = _organization_id AND org_role = 'admin') $$;
    ALTER TABLE labor_rules ADD COLUMN daily_double_time_threshold numeric, ADD COLUMN seventh_day_rule boolean NOT NULL DEFAULT false,
      ADD COLUMN daily_ot_max_wage numeric, ADD COLUMN daily_ot_window text NOT NULL DEFAULT 'business_day';
    CREATE TABLE availability_requests(user_id uuid, location_id uuid, status text, request_type text, hours_requested numeric, start_date date);
    -- Stand-in for labor_shifts() (the real one is never changed by 0144): the shift rows payroll_hours reads.
    CREATE TABLE ls_rows(location_id uuid, user_id uuid, business_date date, clock_in timestamptz, clock_out timestamptz,
      estimated_end timestamptz, paid_hours numeric, wage numeric, resolved_zero boolean DEFAULT false, missing_clock_out boolean DEFAULT false);
    CREATE FUNCTION labor_shifts(_location_id uuid, _start date, _end date)
      RETURNS TABLE(user_id uuid, business_date date, clock_in timestamptz, clock_out timestamptz, estimated_end timestamptz,
        paid_hours numeric, wage numeric, resolved_zero boolean, missing_clock_out boolean)
      LANGUAGE sql STABLE AS $$ SELECT r.user_id, r.business_date, r.clock_in, r.clock_out, r.estimated_end, r.paid_hours, r.wage,
        r.resolved_zero, r.missing_clock_out FROM ls_rows r WHERE r.location_id = _location_id AND r.business_date BETWEEN _start AND _end $$;
  `);
  await db.exec(PAYROLL_FIXTURE);
  for (const c of PAY_CALLERS) payrollBefore[c] = await payrollRows(c);
  await expect(payrollRows(P_SHM)).rejects.toThrow(/permission denied/); // below manager: no payroll, before and after
  await dropPayrollPeople();
  before = await snapshot();
  beforeHash = await untouched();
  await asOwner();
  await db.exec(MIGRATION);
}, 60000);

type Split = { location_id: string; percentage: number | string };
const save = (user: string, loc: string | Split[], weekly: number, from: string) =>
  db.query(`SELECT public.save_employee_salary($1::uuid, $2::numeric, $3::date, $4::jsonb) AS id`,
    [user, weekly, from, JSON.stringify(typeof loc === 'string' ? [{ location_id: loc, percentage: 100 }] : loc)]);
const end = (user: string, last: string) => db.query(`SELECT public.end_employee_salary($1::uuid, $2::date) AS n`, [user, last]);
const wipe = async () => { await asOwner(); await setToday(TODAY); await db.exec(`SET app.employee_salary_internal = 'on'; DELETE FROM employee_salary; RESET app.employee_salary_internal; DELETE FROM location_closures; DELETE FROM location_holiday_closures; UPDATE profiles SET is_active = true WHERE NOT is_active`); };

describe('0144 employee salary migration', () => {
  it('runs again cleanly, starts empty, and changes NO labor number while there are no salary rows', async () => {
    await asOwner();
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
    const after = await snapshot();
    expect(after).toEqual(before);
    expect(after.scorecard).toBe(2);
    expect(after.scorecardRows.map((r: any) => num(r.final_labor_dollars))).toEqual([400, 400]);
    expect(num(after[`store ${LOC} ${TODAY}`].cost)).toBe(400); // GM 8h*$30 + TM 8h*$20
  });

  it('refuses to run over a live function that changed since it was written', async () => {
    await asOwner();
    const bad = new PGlite();
    await bad.exec(`CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
      CREATE FUNCTION public._is_store_closed(uuid, date) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION public._store_labor(uuid, date, boolean) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;`);
    await expect(bad.exec(MIGRATION)).rejects.toThrow(/missing|changed since/);
    await bad.close();
  });

  it('÷7 on a 7-day store, ÷6 when a weekday is closed in store hours; closed weekday = $0', async () => {
    await wipe();
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1050, TODAY);
    await save(GM6, LOC6, 1200, TODAY);
    await asOwner();
    let w7 = 0, w6 = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(TODAY, i);
      w7 += (await salary(LOC, d))!;
      w6 += (await salary(LOC6, d))!;
    }
    expect(await salary(LOC, TODAY)).toBe(150);
    expect(await salary(LOC6, TODAY)).toBe(200);
    expect(await salary(LOC6, addDays(TODAY, 6))).toBe(0); // Sunday, closed in store hours
    expect(w7).toBe(1050);
    expect(w6).toBe(1200);
    expect(await salary(LOCT, TODAY)).toBe(0); // nobody booked there
  });

  it('labor workweek follows labor_rules.workweek_start_dow', async () => {
    await asOwner();
    // Week starting Sunday at LOC6: Sun closed, so still 6 open days in that week.
    await db.exec(`INSERT INTO labor_rules(location_id, workweek_start_dow) VALUES ('${LOC6}', 0)`);
    expect((await q(`SELECT public._salary_week_open_days('${LOC6}', '${TODAY}') AS n`))[0].n).toBe(6);
    await db.exec(`UPDATE location_hours SET is_closed = true WHERE location_id = '${LOC6}' AND day_of_week = 1`); // also closed Mondays
    expect((await q(`SELECT public._salary_week_open_days('${LOC6}', '${addDays(TODAY, 1)}') AS n`))[0].n).toBe(5);
    expect(await salary(LOC6, TODAY)).toBe(0);
    expect(await salary(LOC6, addDays(TODAY, 1))).toBe(240);
    await db.exec(`UPDATE location_hours SET is_closed = false WHERE location_id = '${LOC6}' AND day_of_week = 1; DELETE FROM labor_rules`);
  });

  it('$0 on a Store Closure date and on a ticked repeating holiday (0143); the week divides by the days left', async () => {
    await asOwner();
    await db.exec(`INSERT INTO location_closures(location_id, closure_date, label) VALUES ('${LOC}', '${addDays(TODAY, 2)}', 'Remodel')`);
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(0);
    expect(await salary(LOC, TODAY)).toBe(175); // 1050 / 6
    // Thanksgiving 2026-11-26 (Thursday) ticked: that week has 6 open days.
    await db.exec(`INSERT INTO location_holiday_closures(location_id, holiday_key) VALUES ('${LOC}', 'thanksgiving')`);
    expect(await salary(LOC, '2026-11-26')).toBe(0);
    expect(await salary(LOC, '2026-11-23')).toBe(175);
    let wk = 0;
    for (let i = 0; i < 7; i++) wk += (await salary(LOC, addDays('2026-11-23', i)))!;
    expect(wk).toBe(1050);
    await db.exec(`DELETE FROM location_closures; DELETE FROM location_holiday_closures`);
    expect(await salary(LOC, TODAY)).toBe(150);
  });

  it('closed day with no sales: labor % is empty (dash), salary $0', async () => {
    await asOwner();
    await db.exec(`INSERT INTO location_closures(location_id, closure_date) VALUES ('${LOC}', '${addDays(TODAY, 3)}')`);
    await as('service_role');
    const r = await storeLabor(LOC, addDays(TODAY, 3));
    expect(num(r.cost)).toBe(0);
    expect(r.labor_pct).toBeNull();
    await asOwner();
    await db.exec(`DELETE FROM location_closures`);
  });

  it('posts on open days with no punches (call-out / day off) and never needs a shift', async () => {
    await as('service_role');
    const fut = await storeLabor(LOC, addDays(TODAY, 1)); // no punches, no shift for GM
    expect(num(fut.hours)).toBe(0);
    expect(num(fut.cost)).toBe(150);
    expect(fut.labor_pct).toBeNull(); // no sales yet -> dash
  });

  it('no double count: a salaried person\'s punches and shifts add $0 hourly; hourly staff unchanged', async () => {
    await as('service_role');
    const t = await storeLabor(LOC, TODAY, true);
    expect(num(t.hours)).toBe(16); // GM's hours still count as hours
    expect(num(t.cost)).toBe(310); // TM 160 + GM salary 150 (GM's 8h*$30 = 240 not added)
    expect(num(t.labor_pct)).toBeCloseTo(310 / 1500 * 100, 6);
    // payroll-side numbers are the punch math, unchanged:
    const pay = (await q(`SELECT cost FROM public.labor_day_totals('${LOC}', '${TODAY}', true)`))[0];
    expect(num(pay.cost)).toBe(400);
    const s = await sched(LOC, addDays(TODAY, 2)); // GM 8h ($0) + TM 6h*$20 + GM salary
    expect(num(s.dollars)).toBe(120 + 150);
    expect(num(s.pct)).toBe(13.5);
    const p = await pace(LOC, TODAY);
    expect(num(p.worked_labor_dollars)).toBe(310);
    // Both still show 7 remaining scheduled hours (store clock vs fixture times); GM's cost $0, TM's 7h*$20.
    expect(num(p.remaining_scheduled_hours)).toBe(14);
    expect(num(p.remaining_labor_dollars)).toBe(140);
    expect(num(p.pace_labor_dollars)).toBe(450);
    expect(p.wage_missing_count).toBe(0);
    const f = await pace(LOC, addDays(TODAY, 2)); // schedule-only day: salary + TM's 6h only
    expect(f.mode).toBe('schedule_only');
    expect(num(f.pace_labor_dollars)).toBe(270);
    const wk = await weekCheck(sid.LOC);
    const day = (d: string) => wk.days.find((x: any) => x.date === d);
    expect(num(day(TODAY).scheduled_cost)).toBe(160 + 150);
    expect(num(day(addDays(TODAY, 2)).scheduled_cost)).toBe(120 + 150);
    expect(num(day(addDays(TODAY, 6)).scheduled_cost)).toBe(150); // no shifts, salary still lands
    expect(num(wk.scheduled_cost)).toBe(160 + 120 + 1050);
  });

  it('salaried at one store, punching at another: $0 hourly there too, salary only where booked', async () => {
    await asOwner();
    await db.exec(`INSERT INTO pair_stub(location_id, business_date, user_id, worked_sec) VALUES ('${LOC6}', '${TODAY}', '${GM}', 14400)`);
    await as('service_role');
    expect(num((await storeLabor(LOC6, TODAY, true)).cost)).toBe(200); // GM6 salary; GM's 4h at $30 not counted
    await asOwner();
    await db.exec(`DELETE FROM pair_stub WHERE location_id = '${LOC6}'`);
  });

  it('past days are never re-priced: cached and recomputed days before the start date are unchanged', async () => {
    await as('service_role');
    expect(await storeLabor(LOC, addDays(TODAY, -1))).toEqual(before[`store ${LOC} ${addDays(TODAY, -1)}`]);
    expect(await storeLabor(LOC, addDays(TODAY, -3))).toEqual(before[`store ${LOC} ${addDays(TODAY, -3)}`]);
    expect(await sched(LOC, addDays(TODAY, -1))).toEqual(before[`sched ${LOC} ${addDays(TODAY, -1)}`]);
    expect((await pace(LOC, addDays(TODAY, -1))).mode).toBe('unavailable'); // pace never prices past days
  });

  it('scorecard final labor includes salary once the day is past', async () => {
    // GM's open-ended salary (from TODAY) covers D1/D2: TM 8h*$20 + GM $150 salary (GM's own 8h*$30 not added).
    expect(await fillScorecard()).toBe(2);
    const sc = await q(`SELECT final_labor_dollars AS c, actual_pct AS p FROM labor_pace_scorecard ORDER BY business_date DESC`);
    expect(sc.map((r) => [num(r.c), num(r.p)])).toEqual([[310, 20.67], [310, 15.5]]);
  });

  it('register-labor stores: untouched without a row; with an explicit row, POS cost + salary', async () => {
    await as('service_role');
    expect(await storeLabor(LOCT, TODAY, true)).toEqual(before[`storeLive ${LOCT} ${TODAY}`]);
    await as('authenticated', ADMIN);
    await save(TM2, LOCT, 700, TODAY);
    await as('service_role');
    expect(num((await storeLabor(LOCT, TODAY, true)).cost)).toBe(190 + 100);
    await asOwner();
    await db.exec(`SET app.employee_salary_internal = 'on'; DELETE FROM employee_salary WHERE user_id = '${TM2}'; RESET app.employee_salary_internal;`);
  });

  it('start date is today forward only (RPC, service role and direct writes)', async () => {
    await as('authenticated', ADMIN);
    await expect(save(TM, LOC, 900, addDays(TODAY, -1))).rejects.toThrow(/today or later/);
    await as('service_role');
    await expect(db.exec(`INSERT INTO employee_salary(user_id, location_id, weekly_salary, effective_from) VALUES ('${TM}', '${LOC}', 900, '${addDays(TODAY, -2)}')`)).rejects.toThrow(/today or later/);
    // a started row can't be edited or deleted, only ended
    await setToday(addDays(TODAY, 1));
    await expect(db.exec(`UPDATE employee_salary SET weekly_salary = 2000 WHERE user_id = '${GM}'`)).rejects.toThrow(/only be ended/);
    await expect(db.exec(`DELETE FROM employee_salary WHERE user_id = '${GM}'`)).rejects.toThrow(/only be ended/);
    await expect(db.exec(`UPDATE employee_salary SET effective_to = '${addDays(TODAY, -1)}' WHERE user_id = '${GM}'`)).rejects.toThrow(/yesterday or later/);
    await setToday(TODAY);
    await as('authenticated', ADMIN);
    await expect(save(GM, LOC, 0, TODAY)).rejects.toThrow(/above \$0/);
    await expect(save(GM, LOCT, 1000, TODAY)).rejects.toThrow(/one of this person's stores/);
  });

  it('raise from a future date: old rate through the day before, new rate after; no overlaps', async () => {
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1400, addDays(TODAY, 7));
    await asOwner();
    expect(await salary(LOC, addDays(TODAY, 6))).toBe(150);
    expect(await salary(LOC, addDays(TODAY, 7))).toBe(200);
    const rows = await q(`SELECT weekly_salary::text AS w, effective_from::text AS f, effective_to::text AS t FROM employee_salary WHERE user_id = '${GM}' ORDER BY effective_from`);
    expect(rows).toEqual([{ w: '1050.00', f: TODAY, t: addDays(TODAY, 6) }, { w: '1400.00', f: addDays(TODAY, 7), t: null }]);
    await as('service_role');
    await expect(db.exec(`INSERT INTO employee_salary(user_id, location_id, weekly_salary, effective_from) VALUES ('${GM}', '${LOC6}', 500, '${addDays(TODAY, 3)}')`)).rejects.toThrow(/already has a salary/);
    // multi-store manager: moving the booking to LOC6 from a date ends the LOC row
    await as('authenticated', ADMIN);
    await save(GM, LOC6, 1400, addDays(TODAY, 7));
    await asOwner();
    expect(await salary(LOC, addDays(TODAY, 7))).toBe(0);
    expect(await salary(LOC6, addDays(TODAY, 7))).toBe(433.33); // GM6 1200/6 + GM 1400/6 (LOC6 closed Sundays)
  });

  it('back to hourly: salary stops after the last day; their punches cost hourly again from then', async () => {
    await as('authenticated', ADMIN);
    await end(GM, addDays(TODAY, 2));
    await asOwner();
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(150);
    expect(await salary(LOC, addDays(TODAY, 3))).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM employee_salary WHERE user_id = '${GM}'`))[0].n).toBe(1); // future LOC6 row removed
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1050, addDays(TODAY, 3)); // back on salary for the next tests
  });

  it('deactivation ends salary today (today stays posted); reactivation after a gap starts again that day, gap stays $0', async () => {
    await asOwner();
    await db.exec(`SET app.employee_salary_internal = 'on'; DELETE FROM employee_salary WHERE user_id = '${GM}'; RESET app.employee_salary_internal;`);
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1050, TODAY);
    await save(TM, LOC, 700, addDays(TODAY, 5)); // future start
    await asOwner();
    await setToday(addDays(TODAY, 1));
    await db.exec(`UPDATE profiles SET is_active = false WHERE id IN ('${GM}', '${TM}')`);
    expect(await salary(LOC, addDays(TODAY, 1))).toBe(150); // deactivation day already posted
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(0);
    expect(await salary(LOC, TODAY)).toBe(150); // earlier days never erased
    expect(await salary(LOC, addDays(TODAY, 6))).toBe(0); // TM's future start called off
    await setToday(addDays(TODAY, 4));
    await db.exec(`UPDATE profiles SET is_active = true WHERE id IN ('${GM}', '${TM}')`);
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(0);
    expect(await salary(LOC, addDays(TODAY, 3))).toBe(0);
    expect(await salary(LOC, addDays(TODAY, 4))).toBe(150);
    expect(await salary(LOC, addDays(TODAY, 5))).toBe(250); // GM 150 + TM 100 (future start came back)
    const gm = await q(`SELECT effective_from::text AS f, effective_to::text AS t FROM employee_salary WHERE user_id = '${GM}' ORDER BY effective_from`);
    expect(gm).toEqual([{ f: TODAY, t: addDays(TODAY, 1) }, { f: addDays(TODAY, 4), t: null }]);
    // same-day off/on: reopened, no gap, no duplicate
    await db.exec(`UPDATE profiles SET is_active = false WHERE id = '${GM}'; UPDATE profiles SET is_active = true WHERE id = '${GM}'`);
    expect((await q(`SELECT count(*)::int AS n FROM employee_salary WHERE user_id = '${GM}'`))[0].n).toBe(2);
    expect(await salary(LOC, addDays(TODAY, 10))).toBe(250);
    await setToday(TODAY);
    // can't put an inactive person on salary
    await db.exec(`UPDATE profiles SET is_active = false WHERE id = '${MGR}'`);
    await as('authenticated', ADMIN);
    await expect(save(MGR, LOC, 900, TODAY)).rejects.toThrow(/inactive/);
    await asOwner();
    await db.exec(`UPDATE profiles SET is_active = true WHERE id = '${MGR}'`);
  });

  it('RLS + RPC access: admins at the store read/write a manager\'s salary; other managers, team members, other orgs and anon cannot', async () => {
    await wipe();
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1050, TODAY);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(1);
    expect((await q(`SELECT created_by FROM employee_salary`))[0].created_by).toBe(ADMIN);
    await expect(db.exec(`INSERT INTO employee_salary(user_id, location_id, weekly_salary, effective_from) VALUES ('${TM}', '${LOC}', 1, '${TODAY}')`)).rejects.toThrow(/permission denied/);
    await as('authenticated', MGR);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
    await expect(save(TM, LOC, 900, TODAY)).rejects.toThrow(/permission denied/);
    await expect(end(GM, TODAY)).rejects.toThrow(/permission denied/);
    await as('authenticated', TM);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
    await as('authenticated', ADMINX);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
    await expect(save(GM, LOC, 900, TODAY)).rejects.toThrow(/permission denied/);
    await as('anon');
    await expect(q(`SELECT 1 FROM employee_salary`)).rejects.toThrow(/permission denied/);
    await expect(q(`SELECT public.save_employee_salary('${GM}', 1, '${TODAY}', '[]')`)).rejects.toThrow(/permission denied/);
    await as('authenticated', ADMIN);
    await expect(q(`SELECT public._salary_labor_for_date('${LOC}', '${TODAY}')`)).rejects.toThrow(/permission denied/);
  });

  it('get_salary_labor: per-day server dollars + who is salaried, only for people the caller may see', async () => {
    await as('authenticated', ADMIN); // admin sees managers' pay (GM is a manager)
    const rows = await q(`SELECT labor_date::text AS d, salary_dollars AS s, salaried_user_ids AS u FROM public.get_salary_labor('${LOC}', '${TODAY}', '${addDays(TODAY, 6)}') ORDER BY 1`);
    expect(rows.length).toBe(7);
    expect(rows.reduce((t, r) => t + Number(r.s), 0)).toBe(1050);
    expect(rows[0].u).toEqual([GM]);
    const pastRows = await q(`SELECT salary_dollars AS s, salaried_user_ids AS u FROM public.get_salary_labor('${LOC}', '${addDays(TODAY, -7)}', '${addDays(TODAY, -1)}')`);
    expect(pastRows.length).toBe(0);
    await as('authenticated', MGR); // manager does not see another manager's pay: salary not counted, GM not listed
    const mgrRows = await q(`SELECT salary_dollars AS s, salaried_user_ids AS u FROM public.get_salary_labor('${LOC}', '${TODAY}', '${addDays(TODAY, 6)}')`);
    expect(mgrRows.length).toBe(7);
    expect(mgrRows.every((r) => Number(r.s) === 0 && r.u.length === 0)).toBe(true);
    await as('authenticated', SM); // scheduling manager: sees blended rates, never salary
    expect((await q(`SELECT 1 FROM public.get_salary_labor('${LOC}', '${TODAY}', '${addDays(TODAY, 6)}')`)).length).toBe(0);
    await as('authenticated', TM);
    expect((await q(`SELECT 1 FROM public.get_salary_labor('${LOC}', '${TODAY}', '${addDays(TODAY, 6)}')`)).length).toBe(0);
    await as('authenticated', MGR);
    await expect(q(`SELECT 1 FROM public.get_salary_labor('${LOC}', '${TODAY}', '${addDays(TODAY, 90)}')`)).rejects.toThrow(/invalid input/);
  });

  // ───────────── v2: forward-only raises, store splits, store changes, wage visibility ladder ─────────────

  it('forward-only raise mid-week: earlier days keep the old amount, later days get the new one, no catch-up', async () => {
    await wipe();
    await as('authenticated', ADMIN);
    await save(GM, LOC, 1050, TODAY);
    await setToday(addDays(TODAY, 3)); // Thursday
    await save(GM, LOC, 1400, addDays(TODAY, 3));
    await expect(save(GM, LOC, 2000, addDays(TODAY, 2))).rejects.toThrow(/today or later/); // can't reach back
    await asOwner();
    const week = [];
    for (let i = 0; i < 7; i++) week.push(await salary(LOC, addDays(TODAY, i)));
    expect(week).toEqual([150, 150, 150, 200, 200, 200, 200]);
    expect(week.reduce((a, b) => a! + b!, 0)).toBe(1250); // not 1050, not 1400: no catch-up to a yearly total
    expect(await salary(LOC, addDays(TODAY, 9))).toBe(200);
    const rows = await q(`SELECT weekly_salary::text AS w, effective_from::text AS f, effective_to::text AS t FROM employee_salary WHERE user_id = '${GM}' ORDER BY effective_from`);
    expect(rows).toEqual([{ w: '1050.00', f: TODAY, t: addDays(TODAY, 2) }, { w: '1400.00', f: addDays(TODAY, 3), t: null }]);
    await setToday(TODAY);
  });

  it('store split: 33.3 / 33.3 / 33.4 totals exactly 100, each store books its share of its own open days', async () => {
    await wipe();
    await as('authenticated', ADMIN);
    const three = [{ location_id: LOC, percentage: 33.3 }, { location_id: LOC6, percentage: 33.3 }, { location_id: LOCT, percentage: 33.4 }];
    await save(MULTI, three, 1050, TODAY);
    await asOwner();
    expect((await q(`SELECT sum(percentage)::text AS s FROM employee_salary_split`))[0].s).toBe('100.00');
    expect((await q(`SELECT location_id FROM employee_salary WHERE user_id = '${MULTI}'`))[0].location_id).toBe(LOCT); // home = biggest share
    expect(await salary(LOC, TODAY)).toBe(49.95);  // 1050 x 33.3% / 7
    expect(await salary(LOC6, TODAY)).toBe(58.28); // 1050 x 33.3% / 6 (closed Sundays)
    expect(await salary(LOCT, TODAY)).toBe(50.1);  // 1050 x 33.4% / 7
    expect(await salary(LOC6, addDays(TODAY, 6))).toBe(0);
    // 2 decimals also total exactly 100
    await as('authenticated', ADMIN);
    await save(MULTI, [{ location_id: LOC, percentage: 33.33 }, { location_id: LOC6, percentage: 33.33 }, { location_id: LOCT, percentage: 33.34 }], 1050, TODAY);
    await asOwner();
    expect((await q(`SELECT count(*)::int AS n, sum(percentage)::text AS s FROM employee_salary_split`))[0]).toEqual({ n: 3, s: '100.00' });
    // rejected: not 100, a 0% store, 3 decimals, the same store twice, a store that isn't theirs, a store the admin can't reach
    await as('authenticated', ADMIN);
    await expect(save(MULTI, three.map((s) => ({ ...s, percentage: 33.3 })), 1050, TODAY)).rejects.toThrow(/exactly 100%.*99\.9/);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 100.1 }], 1050, TODAY)).rejects.toThrow(/above 0%/);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 100 }, { location_id: LOC6, percentage: 0 }], 1050, TODAY)).rejects.toThrow(/above 0%/);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 33.333 }, { location_id: LOC6, percentage: 66.667 }], 1050, TODAY)).rejects.toThrow(/2 decimals/);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 50 }, { location_id: LOC, percentage: 50 }], 1050, TODAY)).rejects.toThrow(/one share/);
    await expect(save(GM6, [{ location_id: LOC6, percentage: 50 }, { location_id: LOC, percentage: 50 }], 1050, TODAY)).rejects.toThrow(/one of this person's stores/);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 50 }, { location_id: LOCX, percentage: 50 }], 1050, TODAY)).rejects.toThrow(/permission denied/);
    await expect(save(MULTI, [], 1050, TODAY)).rejects.toThrow(/at least one store/);
    // direct writes (service role) are held to the same total at commit, and a started split never changes
    await as('service_role');
    await expect(db.exec(`UPDATE employee_salary_split SET percentage = 50 WHERE location_id = '${LOC}'`)).rejects.toThrow(/exactly 100%/);
    await expect(db.exec(`INSERT INTO employee_salary(user_id, location_id, weekly_salary, effective_from) VALUES ('${TM}', '${LOC}', 700, '${addDays(TODAY, 1)}')`)).rejects.toThrow(/exactly 100%/);
    await setToday(addDays(TODAY, 1));
    await expect(db.exec(`UPDATE employee_salary_split SET percentage = percentage WHERE location_id = '${LOC}'`)).rejects.toThrow(/already started cannot change/);
    await expect(db.exec(`DELETE FROM employee_salary_split WHERE location_id = '${LOC}'`)).rejects.toThrow(/already started cannot change/);
    await setToday(TODAY);
    await as('authenticated', ADMIN);
    await save(MULTI, three, 1050, TODAY);
  });

  it('split changes are forward-only: store removed, store added and deactivation keep past days as booked', async () => {
    // Wednesday: LOCT removed from Mo's profile; the admin re-divides LOC / LOC6 from today.
    await setToday(addDays(TODAY, 2));
    await asOwner();
    await db.exec(`DELETE FROM user_locations WHERE user_id = '${MULTI}' AND location_id = '${LOCT}'`);
    await as('authenticated', ADMIN);
    await expect(save(MULTI, [{ location_id: LOC, percentage: 50 }, { location_id: LOCT, percentage: 50 }], 1050, addDays(TODAY, 2))).rejects.toThrow(/one of this person's stores/);
    await save(MULTI, [{ location_id: LOC, percentage: 50 }, { location_id: LOC6, percentage: 50 }], 1050, addDays(TODAY, 2));
    await asOwner();
    expect(await salary(LOCT, addDays(TODAY, 1))).toBe(50.1); // booked before the change: kept
    expect(await salary(LOCT, addDays(TODAY, 2))).toBe(0);    // removed store's share ends from today
    expect(await salary(LOC, addDays(TODAY, 1))).toBe(49.95);
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(75);
    expect(await salary(LOC6, addDays(TODAY, 2))).toBe(87.5);
    const first = await q(`SELECT es.effective_to::text AS t, (SELECT sum(percentage)::text FROM employee_salary_split sp WHERE sp.salary_id = es.id) AS s,
      (SELECT count(*)::int FROM employee_salary_split sp WHERE sp.salary_id = es.id) AS n FROM employee_salary es WHERE user_id = '${MULTI}' ORDER BY effective_from LIMIT 1`);
    expect(first).toEqual([{ t: addDays(TODAY, 1), s: '100.00', n: 3 }]); // old period + its 3-way split untouched
    // Friday: LOCT added back; the admin adds it to the split from today.
    await setToday(addDays(TODAY, 4));
    await asOwner();
    await db.exec(`INSERT INTO user_locations VALUES ('${MULTI}', '${LOCT}')`);
    await as('authenticated', ADMIN);
    await save(MULTI, [{ location_id: LOC, percentage: 33.3 }, { location_id: LOC6, percentage: 33.3 }, { location_id: LOCT, percentage: 33.4 }], 1050, addDays(TODAY, 4));
    await asOwner();
    expect(await salary(LOCT, addDays(TODAY, 3))).toBe(0);
    expect(await salary(LOCT, addDays(TODAY, 4))).toBe(50.1);
    expect(await salary(LOC, addDays(TODAY, 3))).toBe(75);
    // Saturday: deactivated. Today stays posted, later days $0, earlier days never erased.
    await setToday(addDays(TODAY, 5));
    await db.exec(`UPDATE profiles SET is_active = false WHERE id = '${MULTI}'`);
    expect(await salary(LOCT, addDays(TODAY, 5))).toBe(50.1);
    expect(await salary(LOCT, addDays(TODAY, 6))).toBe(0);
    expect(await salary(LOCT, addDays(TODAY, 1))).toBe(50.1);
    expect(await salary(LOC, addDays(TODAY, 2))).toBe(75);
    // Back the next Tuesday: same salary and split again from that day; the gap stays $0.
    await setToday(addDays(TODAY, 8));
    await db.exec(`UPDATE profiles SET is_active = true WHERE id = '${MULTI}'`);
    expect(await salary(LOCT, addDays(TODAY, 7))).toBe(0);
    expect(await salary(LOCT, addDays(TODAY, 8))).toBe(50.1);
    expect(await salary(LOC6, addDays(TODAY, 8))).toBe(58.28);
    expect((await q(`SELECT count(*)::int AS n FROM employee_salary WHERE user_id = '${MULTI}'`))[0].n).toBe(4);
    await setToday(TODAY);
  });

  // People at LOC and their own hourly wage (wage_history); OAX / ADMINX work only at another org's store.
  const WAGE: Record<string, number> = {
    [TM]: 20, [SHM]: 19.5, [MGR]: 22, [GM]: 30, [MULTI]: 26, [ADMIN]: 40, [ADMIN2]: 41, [OA]: 50, [OA2]: 51,
    [SM]: 18, [GENM]: 33, [BRAND]: 60, [FBC]: 45, [SUPER]: 70, [OAX]: 52,
  };
  const AT_LOC = [TM, SHM, MGR, GM, MULTI, ADMIN, ADMIN2, OA, OA2, SM, GENM, BRAND, FBC, SUPER];
  const TARGETS = [...AT_LOC, OAX, ADMINX];
  const LADDER: Record<string, string[]> = {
    [TM]: [TM], [SHM]: [SHM],
    [MGR]: [MGR, TM, SHM],                                   // manager: + shift managers and team members
    [ADMIN]: [ADMIN, TM, SHM, MGR, GM, MULTI],               // admin: + managers, NOT other admins / org admins
    [ADMIN2]: [ADMIN2, TM, SHM, MGR, GM, MULTI],
    [OA]: AT_LOC, [OA2]: AT_LOC,                                            // org admins: everyone at their stores, incl. other org admins
    [SUPER]: TARGETS,                                        // super_admin (no org_admin role): top of the ladder, sees everyone, every store
    [GENM]: [GENM], [BRAND]: [BRAND], [FBC]: [FBC], [SM]: [SM], // not on the ladder yet: own only
    [OAX]: [OAX],                                            // org admin of another store: nobody here
  };
  const hidden = (viewer: string) => (viewer === SM ? 17 : 15); // scheduling manager keeps the store blended rate (17 here)

  it('wage ladder: hourly wages (batch + single) for every viewer x person pair, store-scoped', async () => {
    await wipe();
    expect(Object.keys(LADDER).length).toBe(13);
    for (const [viewer, sees] of Object.entries(LADDER)) {
      await as('authenticated', viewer);
      for (const loc of [LOC, null]) {
        const rows = await q<{ user_id: string; hourly_wage: string }>(
          `SELECT user_id, hourly_wage FROM public.get_current_wages_batch($1::uuid[], $2::date, $3::uuid)`, [TARGETS, TODAY, loc]);
        const got = Object.fromEntries(rows.map((r) => [r.user_id, Number(r.hourly_wage)]));
        const want = Object.fromEntries(TARGETS.map((t) => [t, sees.includes(t) ? (WAGE[t] ?? 15) : hidden(viewer)]));
        expect({ viewer, loc, got }).toEqual({ viewer, loc, got: want });
      }
      for (const t of TARGETS) {
        const v = num((await q(`SELECT public.get_current_wage($1::uuid, $2::date, $3::uuid) AS v`, [t, TODAY, LOC]))[0].v);
        expect({ viewer, t, v }).toEqual({ viewer, t, v: sees.includes(t) ? (WAGE[t] ?? 15) : hidden(viewer) });
      }
    }
    // cross-store: the org admin asking about a store they don't have gets nothing real
    await as('authenticated', OA);
    expect(num((await q(`SELECT public.get_current_wage('${OAX}', '${TODAY}', '${LOCX}') AS v`))[0].v)).toBe(15);
    expect(num((await q(`SELECT public.get_current_wage('${TM}', '${TODAY}', '${LOCX}') AS v`))[0].v)).toBe(15);
  });

  it('wage ladder: wage_history reads follow it; internal helpers are not callable by app roles', async () => {
    const withHistory = new Set(Object.keys(WAGE));
    for (const [viewer, sees] of Object.entries(LADDER)) {
      await as('authenticated', viewer);
      const rows = await q<{ user_id: string }>(`SELECT DISTINCT user_id FROM wage_history ORDER BY 1`);
      expect({ viewer, rows: rows.map((r) => r.user_id) }).toEqual({ viewer, rows: sees.filter((s) => withHistory.has(s)).sort() });
    }
    await as('authenticated', ADMIN);
    expect((await q(`SELECT public.can_view_employee_wage('${MGR}', '${LOC}') AS a, public.can_view_employee_wage('${ADMIN2}', '${LOC}') AS b`))[0]).toEqual({ a: true, b: false });
    await expect(q(`SELECT public._can_view_employee_wage('${OA}', '${ADMIN2}', '${LOC}')`)).rejects.toThrow(/permission denied/);
    await expect(q(`SELECT public._wage_ladder_rank_of('${OA}')`)).rejects.toThrow(/permission denied/);
    await expect(q(`SELECT public._wage_ladder_rank('admin')`)).rejects.toThrow(/permission denied/);
    await as('anon');
    await expect(q(`SELECT public.can_view_employee_wage('${TM}', NULL)`)).rejects.toThrow(/permission denied/);
    await as('service_role');
    expect((await q(`SELECT public._can_view_employee_wage('${ADMIN}', '${ADMIN2}', '${LOC}') AS a, public._can_view_employee_wage('${OA}', '${OA2}', '${LOC}') AS b,
      public._can_view_employee_wage('${OA}', '${OAX}', NULL) AS c, public._can_view_employee_wage('${SUPER}', '${TM}', '${LOC}') AS d`))[0])
      .toEqual({ a: false, b: true, c: false, d: true });
  });

  it('wage ladder covers salary: salary rows, splits and get_salary_labor; setting salary follows it too', async () => {
    await wipe();
    await as('authenticated', OA); // org admin may set anyone's salary at their stores, incl. another org admin
    await save(TM, LOC, 700, TODAY);
    await save(MGR, LOC, 1050, TODAY);
    await save(ADMIN2, LOC, 1400, TODAY);
    await save(OA2, LOC, 2100, TODAY);
    const SAL: Record<string, string[]> = {
      [TM]: [TM], [SHM]: [], [MGR]: [TM, MGR], [ADMIN]: [TM, MGR], [ADMIN2]: [TM, MGR, ADMIN2], [OA]: [TM, MGR, ADMIN2, OA2],
      [OA2]: [TM, MGR, ADMIN2, OA2], [SUPER]: [TM, MGR, ADMIN2, OA2], [GENM]: [], [BRAND]: [], [FBC]: [], [SM]: [], [OAX]: [],
    };
    const DAY: Record<string, number> = { [TM]: 100, [MGR]: 150, [ADMIN2]: 200, [OA2]: 300 };
    for (const [viewer, sees] of Object.entries(SAL)) {
      await as('authenticated', viewer);
      const rows = await q<{ user_id: string }>(`SELECT user_id FROM employee_salary ORDER BY user_id`);
      expect({ viewer, rows: rows.map((r) => r.user_id) }).toEqual({ viewer, rows: [...sees].sort() });
      expect({ viewer, splits: (await q(`SELECT 1 FROM employee_salary_split`)).length }).toEqual({ viewer, splits: sees.length });
      const lab = await q(`SELECT salary_dollars AS s, salaried_user_ids AS u FROM public.get_salary_labor('${LOC}', '${TODAY}', '${TODAY}')`);
      const rank3 = [MGR, ADMIN, ADMIN2, OA, OA2, SUPER].includes(viewer);
      if (!rank3) expect({ viewer, n: lab.length }).toEqual({ viewer, n: 0 });
      else expect({ viewer, s: Number(lab[0].s), u: [...lab[0].u].sort() })
        .toEqual({ viewer, s: sees.reduce((a, p) => a + DAY[p], 0), u: [...sees].sort() });
    }
    await as('service_role');
    expect(await salary(LOC, TODAY)).toBe(750); // the server number never depends on who is looking
    await as('authenticated', ADMIN);
    await expect(save(ADMIN2, LOC, 1500, TODAY)).rejects.toThrow(/permission denied/); // admin can't touch another admin
    await expect(end(OA2, TODAY)).rejects.toThrow(/permission denied/);
    await save(TM, LOC, 735, TODAY);
    await as('authenticated', MGR);
    await expect(save(TM, LOC, 800, TODAY)).rejects.toThrow(/permission denied/);
    for (const unplaced of [GENM, BRAND, FBC, SM]) {
      await as('authenticated', unplaced);
      await expect(save(TM, LOC, 800, TODAY)).rejects.toThrow(/permission denied/);
    }
    await as('authenticated', OA);
    await end(OA2, addDays(TODAY, 1));
  });

  it('super_admin (NO org_admin role, NO user_locations rows) sits at the top: sees and manages every wage and salary everywhere', async () => {
    await wipe();
    const SUPER2 = U(30);
    await asOwner();
    await db.exec(`
      INSERT INTO profiles(id, full_name) VALUES ('${SUPER2}', 'Sol Super');
      INSERT INTO user_roles VALUES ('${SUPER2}', 'super_admin');
      INSERT INTO wage_history(user_id, hourly_wage, effective_date) VALUES ('${SUPER2}', 80, '2026-01-01');`);
    expect((await q(`SELECT count(*)::int AS n FROM user_locations WHERE user_id = '${SUPER2}'`))[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM user_roles WHERE user_id = '${SUPER2}' AND role <> 'super_admin'`))[0].n).toBe(0);
    expect((await q(`SELECT public._wage_ladder_rank('super_admin') AS a, public._wage_ladder_rank('org_admin') AS b, public._wage_ladder_rank_of('${SUPER2}') AS c`))[0])
      .toEqual({ a: 5, b: 5, c: 5 });

    // hourly wages: batch + single, with a store, without, and at another org's store (LOCX)
    await as('authenticated', SUPER2);
    for (const loc of [LOC, LOCX, null]) {
      const rows = await q<{ user_id: string; hourly_wage: string }>(
        `SELECT user_id, hourly_wage FROM public.get_current_wages_batch($1::uuid[], $2::date, $3::uuid)`, [[...TARGETS, SUPER2], TODAY, loc]);
      const got = Object.fromEntries(rows.map((r) => [r.user_id, Number(r.hourly_wage)]));
      expect({ loc, got }).toEqual({ loc, got: Object.fromEntries([...TARGETS, SUPER2].map((t) => [t, t === SUPER2 ? 80 : (WAGE[t] ?? 15)])) });
    }
    for (const t of [...TARGETS, SUPER2]) {
      const v = num((await q(`SELECT public.get_current_wage($1::uuid, $2::date, $3::uuid) AS v`, [t, TODAY, LOCX]))[0].v);
      expect({ t, v }).toEqual({ t, v: t === SUPER2 ? 80 : (WAGE[t] ?? 15) });
    }
    expect((await q<{ n: number }>(`SELECT count(DISTINCT user_id)::int AS n FROM wage_history`))[0].n).toBe(Object.keys(WAGE).length + 1);

    // salaries: set one at a store the super admin has no user_locations row for, read all, end some
    await save(OAX, LOCX, 1400, TODAY); // OAX works only at LOCX (another org's store)
    await save(TM, LOC, 700, TODAY);
    await save(ADMIN2, LOC, 1400, TODAY);
    expect((await q(`SELECT user_id FROM employee_salary ORDER BY user_id`)).map((r) => r.user_id)).toEqual([TM, ADMIN2, OAX].sort());
    expect((await q(`SELECT 1 FROM employee_salary_split`)).length).toBe(3);
    const lab = async (loc: string) => (await q(`SELECT salary_dollars AS s, salaried_user_ids AS u FROM public.get_salary_labor('${loc}', '${TODAY}', '${TODAY}')`))[0];
    const lx = await lab(LOCX);
    expect({ s: Number(lx.s), u: lx.u }).toEqual({ s: 200, u: [OAX] });
    const l1 = await lab(LOC);
    expect({ s: Number(l1.s), u: [...l1.u].sort() }).toEqual({ s: 300, u: [TM, ADMIN2].sort() });
    expect(((await end(TM, addDays(TODAY, 1))).rows[0] as { n: number }).n).toBe(1);
    await end(OAX, addDays(TODAY, 1));
    expect((await q(`SELECT effective_to::text AS e FROM employee_salary WHERE user_id = '${OAX}'`))[0].e).toBe(addDays(TODAY, 1));
    await as('service_role');
    expect(await salary(LOCX, TODAY)).toBe(200); // the server number never depends on who is looking

    // same person without the super_admin role (general_manager, unplaced): none of it works (so the above is not passing by accident)
    await asOwner();
    await db.exec(`DELETE FROM user_roles WHERE user_id = '${SUPER2}'; INSERT INTO user_roles VALUES ('${SUPER2}', 'general_manager');`);
    await as('authenticated', SUPER2);
    expect(num((await q(`SELECT public.get_current_wage('${TM}', '${TODAY}', '${LOC}') AS v`))[0].v)).toBe(15);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
    await expect(save(ADMIN2, LOC, 1500, TODAY)).rejects.toThrow(/permission denied/);
    await asOwner();
    await db.exec(`DELETE FROM wage_history WHERE user_id = '${SUPER2}'; DELETE FROM user_roles WHERE user_id = '${SUPER2}'; DELETE FROM profiles WHERE id = '${SUPER2}'`);
    await wipe();
  });

  it('a super_admin TARGET is visible only as the ladder allows: super_admin and org_admin (shared store) yes; admin, manager, shift manager, team member no', async () => {
    await wipe();
    await as('authenticated', OA);
    await save(SUPER, LOC, 3500, TODAY); // org admin (shared store LOC) may set a super admin's salary
    const wantYes = [SUPER, OA, OA2];
    const wantNo = [ADMIN, ADMIN2, MGR, MULTI, SHM, TM, GM, GENM, BRAND, FBC, SM, OAX];
    for (const viewer of [...wantYes, ...wantNo]) {
      await as('authenticated', viewer);
      const yes = wantYes.includes(viewer);
      const hide = viewer === SM ? 17 : 15;
      const w = num((await q(`SELECT public.get_current_wage('${SUPER}', '${TODAY}', '${LOC}') AS v`))[0].v);
      expect({ viewer, w }).toEqual({ viewer, w: yes ? 70 : hide });
      const b = (await q(`SELECT hourly_wage FROM public.get_current_wages_batch(ARRAY['${SUPER}']::uuid[], '${TODAY}', '${LOC}')`))[0].hourly_wage;
      expect({ viewer, b: Number(b) }).toEqual({ viewer, b: yes ? 70 : hide });
      expect({ viewer, can: (await q(`SELECT public.can_view_employee_wage('${SUPER}', '${LOC}') AS c`))[0].c }).toEqual({ viewer, can: yes });
      expect({ viewer, hist: (await q(`SELECT 1 FROM wage_history WHERE user_id = '${SUPER}'`)).length > 0 }).toEqual({ viewer, hist: yes });
      expect({ viewer, sal: (await q(`SELECT 1 FROM employee_salary WHERE user_id = '${SUPER}'`)).length }).toEqual({ viewer, sal: yes ? 1 : 0 });
    }
    // store-scoped: an org admin who does not share a store with the super admin still can't see them
    await as('service_role');
    expect((await q(`SELECT public._can_view_employee_wage('${OAX}', '${SUPER}', NULL) AS a, public._can_view_employee_wage('${OA}', '${SUPER}', '${LOCX}') AS b`))[0]).toEqual({ a: false, b: false });
    // an admin can't change a super admin's salary
    await as('authenticated', ADMIN);
    await expect(end(SUPER, addDays(TODAY, 1))).rejects.toThrow(/permission denied/);
    await expect(save(SUPER, LOC, 4000, TODAY)).rejects.toThrow(/permission denied/);
    await wipe();
  });

  it('Option A: _wage_for_labor is internal (service role only) and answers the real wage; get_current_wage has no PG_CONTEXT and still follows the ladder', async () => {
    await addPayrollPeople();
    const src = (await q<{ s: string }>(`SELECT prosrc AS s FROM pg_proc WHERE proname = 'get_current_wage'`))[0].s;
    expect(src).not.toMatch(/pg_context|payroll_hours/i);
    expect(src).toMatch(/_can_view_employee_wage/);
    expect(src).toMatch(/_wage_for_labor/);
    expect((await q(`SELECT prosecdef AS d, proconfig AS c FROM pg_proc WHERE proname = '_wage_for_labor'`))[0]).toEqual({ d: true, c: ['search_path=public, pg_temp'] });
    for (const role of ['anon', 'authenticated'] as const) {
      await as(role, role === 'authenticated' ? ADMIN : undefined);
      await expect(q(`SELECT public._wage_for_labor('${MGR}', '${TODAY}')`)).rejects.toThrow(/permission denied/);
    }
    await asOwner();
    await db.exec(`CREATE ROLE plain_user; GRANT USAGE ON SCHEMA public TO plain_user; SET ROLE plain_user;`); // PUBLIC only
    await expect(q(`SELECT public._wage_for_labor('${MGR}', '${TODAY}')`)).rejects.toThrow(/permission denied/);
    await asOwner();
    await as('service_role');
    const real = async (u: string, d = TODAY) => num((await q(`SELECT public._wage_for_labor($1::uuid, $2::date) AS w`, [u, d]))[0].w);
    expect(await real(MGR)).toBe(22);
    expect(await real(GM6)).toBe(25);          // no wage_history -> profiles.hourly_wage
    expect(await real(P_NOWAGE)).toBe(15);     // nothing anywhere -> 15.00
    expect(await real(P_ZERO)).toBe(0);        // $0 stays $0 (payroll_hours turns it into "wage missing" exactly as before)
    expect(await real(P_MGR2, PD(-5))).toBe(24);
    expect(await real(P_MGR2, PD(-4))).toBe(25); // dated: raise from its effective date
    const cur = async (u: string) => num((await q(`SELECT public.get_current_wage($1::uuid, $2::date) AS w`, [u, TODAY]))[0].w);
    await as('authenticated', MGR);
    expect([await cur(MGR), await cur(TM), await cur(SHM), await cur(MULTI), await cur(ADMIN), await cur(SUPER)]).toEqual([22, 20, 19.5, 15, 15, 15]);
    await as('authenticated', ADMIN);
    expect([await cur(MGR), await cur(ADMIN2), await cur(OA2)]).toEqual([22, 15, 15]);
    await as('authenticated', SUPER);
    expect([await cur(ADMIN2), await cur(OA2), await cur(OAX)]).toEqual([41, 51, 52]);
    await as('authenticated', SM);
    expect(await cur(TM)).toBe(17); // scheduling manager: store blended rate, as before
    await as('authenticated', TM);
    expect([await cur(TM), await cur(MGR)]).toEqual([20, 15]);
    await dropPayrollPeople();
  });

  it('payroll_hours ZERO DIFF: every hour / OT / DT / PTO / weeks / open-shift / wage_missing number identical for manager, admin, org admin, super admin; Rate (wage) per the ladder', async () => {
    await addPayrollPeople();
    await db.exec(`INSERT INTO labor_rules(location_id, daily_overtime_threshold, daily_double_time_threshold, seventh_day_rule)
      VALUES ('${LOCP}', 8, 12, true) ON CONFLICT (location_id) DO NOTHING`); // an earlier test clears labor_rules
    await setToday(TODAY);
    await as('service_role');
    await save(P_SAL, LOCP, 1400, TODAY); // a salary row present must not move payroll_hours either
    await asOwner();
    const full = payrollBefore[SUPER];
    const by = (rows: any[]) => Object.fromEntries(rows.map((r) => [r.user_id, r]));
    const b = by(full);
    expect(Object.keys(b).sort()).toEqual([P_TM, P_SHM, P_MGR2, P_ADM2, P_OA2, P_SUP, P_NOWAGE, P_ZERO, P_SAL, C_MGR, C_ADM].sort());
    expect(Number(b[P_TM].ot_hours)).toBeGreaterThan(0);
    expect(Number(b[P_TM].dt_hours)).toBeGreaterThan(0);
    expect(Number(b[P_TM].pto_hours)).toBe(4);
    expect(b[P_TM].wage).toBe('18.5');           // latest shift wage (mid-period change on the shift rows)
    expect(b[P_MGR2].wage).toBe('25');           // fallback: wage on the period's last day (raise mid-period)
    expect(b[P_NOWAGE].wage).toBe('15.00');      // fallback 15.00, as before
    expect([b[P_ZERO].wage, b[P_ZERO].wage_missing]).toEqual([null, true]);
    expect(b[P_ADM2].open_shift_count).toBe(1);
    expect(Number(b[P_SHM].pto_hours)).toBe(8);
    for (const c of [C_MGR, C_ADM, C_OA]) expect(payrollBefore[c]).toEqual(full); // pre-0144: every caller got the same rows

    // after 0144: org admin + super admin -> 100% row-for-row identical, Rate included
    expect(await payrollRows(SUPER)).toEqual(payrollBefore[SUPER]);
    expect(await payrollRows(C_OA)).toEqual(payrollBefore[C_OA]);
    // manager / admin -> every column identical except Rate, NULL for exactly the people the ladder hides
    const hidden: Record<string, string[]> = {
      [C_MGR]: [P_MGR2, P_SAL, P_ADM2, P_OA2, P_SUP, C_ADM],  // same rank (manager) and higher
      [C_ADM]: [P_ADM2, P_OA2, P_SUP],                         // same rank (admin) and higher
    };
    for (const c of [C_MGR, C_ADM]) {
      const after = await payrollRows(c);
      const expected = payrollBefore[c].map((r) => (hidden[c].includes(r.user_id) ? { ...r, wage: null } : r));
      expect(after).toEqual(expected);
      expect(after.find((r: any) => r.user_id === c).wage).not.toBeNull(); // own Rate shown
      for (const h of hidden[c]) expect(by(payrollBefore[c])[h].wage).not.toBeNull(); // really masked, not missing
    }
    expect(by(await payrollRows(C_ADM))[P_MGR2].wage).toBe('25'); // admin sees managers
    expect(by(await payrollRows(C_MGR))[P_TM].wage).toBe('18.5'); // manager sees team members
    await expect(payrollRows(P_SHM)).rejects.toThrow(/permission denied/);
    // body = live body + only the 0144 lines, with the one wage call swapped
    const src = (await q<{ s: string }>(`SELECT prosrc AS s FROM pg_proc WHERE proname = 'payroll_hours'`))[0].s;
    const live = FX('payroll_hours_pre0144.sql');
    const liveSrc = live.slice(live.indexOf('AS $$') + 5, live.lastIndexOf('$$'));
    const strip = (t: string) => t.split('\n').filter((l) => !/0144/.test(l)).join('\n');
    expect(strip(src).replace('public._wage_for_labor(u.uid, _end)', 'public.get_current_wage(u.uid, _end)')).toBe(liveSrc);
    expect(src).not.toMatch(/get_current_wage/);
    expect((await q(`SELECT provolatile AS v FROM pg_proc WHERE proname = 'payroll_hours'`))[0].v).toBe('v');
    await dropPayrollPeople();
    await wipe();
  });

  it('get_visible_wages_batch: real wage for self + whoever the ladder allows; can_view=false and NULL (never 15.00) for everyone else', async () => {
    await asOwner();
    const ids = [MGR, SHM, TM, MULTI, ADMIN, ADMIN2, OA2, SUPER];
    const read = async () => Object.fromEntries((await q<{ user_id: string; can_view: boolean; hourly_wage: string | null }>(
      `SELECT user_id, can_view, hourly_wage FROM public.get_visible_wages_batch($1::uuid[], $2::date, $3::uuid)`, [ids, TODAY, LOC]))
      .map((r) => [r.user_id, r.can_view ? num(r.hourly_wage) : (r.hourly_wage === null ? 'hidden' : 'LEAK')]));
    await as('authenticated', MGR);
    expect(await read()).toEqual({ [MGR]: 22, [SHM]: 19.5, [TM]: 20, [MULTI]: 'hidden', [ADMIN]: 'hidden', [ADMIN2]: 'hidden', [OA2]: 'hidden', [SUPER]: 'hidden' });
    await as('authenticated', ADMIN);
    expect(await read()).toEqual({ [MGR]: 22, [SHM]: 19.5, [TM]: 20, [MULTI]: 26, [ADMIN]: 40, [ADMIN2]: 'hidden', [OA2]: 'hidden', [SUPER]: 'hidden' });
    await as('authenticated', OA);
    expect(await read()).toEqual({ [MGR]: 22, [SHM]: 19.5, [TM]: 20, [MULTI]: 26, [ADMIN]: 40, [ADMIN2]: 41, [OA2]: 51, [SUPER]: 70 });
    await as('authenticated', SUPER);
    expect(await read()).toEqual({ [MGR]: 22, [SHM]: 19.5, [TM]: 20, [MULTI]: 26, [ADMIN]: 40, [ADMIN2]: 41, [OA2]: 51, [SUPER]: 70 });
    await as('authenticated', SHM);
    expect(await read()).toEqual({ [MGR]: 'hidden', [SHM]: 19.5, [TM]: 'hidden', [MULTI]: 'hidden', [ADMIN]: 'hidden', [ADMIN2]: 'hidden', [OA2]: 'hidden', [SUPER]: 'hidden' });
    await as('anon');
    await expect(read()).rejects.toThrow(/permission denied/);
    await asOwner();
  });

  it('get_schedule_hidden_labor: what the app prices itself + the hidden part = the real Day / Week totals, identical for manager, admin, org admin, super admin; never per person', async () => {
    await wipe();
    await db.exec(`INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, start_time, end_time) VALUES
      ('${sid.LOC}', '${ADMIN2}', '${TODAY}', '09:00', '17:00'), ('${sid.LOC}', '${OA2}', '${addDays(TODAY, 1)}', '10:00', '18:00'),
      ('${sid.LOC}', '${SUPER}', '${TODAY}', '12:00', '16:00'), ('${sid.LOC}', '${MULTI}', '${addDays(TODAY, 2)}', '09:00', '17:00'),
      ('${sid.LOC}', '${MGR}', '${addDays(TODAY, 3)}', '08:00', '19:00'), ('${sid.LOC}', '${SHM}', '${addDays(TODAY, 3)}', '08:00', '12:00'),
      ('${sid.LOC}', '${ADMIN}', '${addDays(TODAY, 4)}', '09:00', '15:00')`);
    await as('service_role');
    await save(MULTI, LOC, 700, TODAY);
    await save(OA2, LOC, 1400, TODAY);
    await asOwner();
    const week = await weekCheck(sid.LOC); // the server's real Day / Week numbers (approval check)
    const days = Array.from({ length: 7 }, (_, i) => addDays(TODAY, i));
    const people = (await q<{ u: string }>(`SELECT DISTINCT user_id AS u FROM scheduled_shifts WHERE schedule_id = $1
      UNION SELECT user_id FROM employee_salary`, [sid.LOC])).map((r) => r.u);
    const totals: Record<string, any> = {};
    for (const viewer of [MGR, ADMIN, OA, SUPER]) {
      await asOwner();
      const visible: string[] = [];
      for (const u of people) {
        if (u === viewer || (await q(`SELECT public._can_view_employee_wage($1::uuid, $2::uuid, $3::uuid) AS ok`, [viewer, u, LOC]))[0].ok) visible.push(u);
      }
      // what the app prices itself: visible people's shifts at their real wage ($0 salaried) + visible salary
      const vis = await q<{ d: string; h: string; c: string }>(`SELECT x->>'date' AS d, x->>'hours' AS h, x->>'cost' AS c FROM jsonb_array_elements(
        public.labor_week_pay((SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'shift_date', s.shift_date, 'start_time', s.start_time,
          'end_time', s.end_time, 'wage', CASE WHEN public._salary_covers_user(s.user_id, s.shift_date) THEN 0 ELSE public._wage_for_labor(s.user_id, s.shift_date) END)), '[]')
          FROM scheduled_shifts s WHERE s.schedule_id = $1 AND s.user_id = ANY($2::uuid[]) AND NOT coalesce(s.is_time_off, false) AND NOT coalesce(s.is_phantom, false)),
          (SELECT to_jsonb(lr) FROM labor_rules lr WHERE lr.location_id = $3))->'days') x`, [sid.LOC, visible, LOC]);
      const visSalary = async (d: string) => num((await q(`SELECT coalesce(sum(amount), 0) AS v FROM public._salary_people_for_date($1::uuid, $2::date) WHERE user_id = ANY($3::uuid[])`, [LOC, d, visible]))[0].v)!;
      await as('authenticated', viewer);
      const hid = await q<{ labor_date: any; hidden_hours: string; hidden_dollars: string }>(`SELECT * FROM public.get_schedule_hidden_labor($1::uuid, $2::date, $3::date)`, [LOC, TODAY, addDays(TODAY, 6)]);
      expect(Object.keys(hid[0]).sort()).toEqual(['hidden_dollars', 'hidden_hours', 'labor_date']); // aggregates only, nobody's wage
      expect(hid).toHaveLength(7);
      let wkCost = 0, wkHours = 0, hiddenCost = 0;
      await asOwner();
      for (const [i, d] of days.entries()) {
        const v = vis.find((r) => r.d === d);
        const h = hid[i];
        const cost = Number(v?.c ?? 0) + (await visSalary(d)) + Number(h.hidden_dollars);
        const hours = Number(v?.h ?? 0) + Number(h.hidden_hours);
        const server = week.days.find((x: any) => x.date === d);
        expect(cost).toBeCloseTo(Number(server.scheduled_cost), 2);
        expect(hours).toBeCloseTo(Number(server.scheduled_hours), 2);
        wkCost += cost; wkHours += hours; hiddenCost += Number(h.hidden_dollars);
      }
      expect(wkCost).toBeCloseTo(Number(week.scheduled_cost), 2);
      expect(wkHours).toBeCloseTo(Number(week.scheduled_hours), 2);
      totals[viewer] = { cost: Math.round(wkCost * 100), hours: Math.round(wkHours * 100), hiddenCost };
    }
    expect(new Set(Object.values(totals).map((t: any) => `${t.cost}/${t.hours}`)).size).toBe(1); // same real totals for every viewer
    expect(totals[MGR].hiddenCost).toBeGreaterThan(0);  // manager: admins / org admin / super admin / other manager priced server-side
    expect(totals[ADMIN].hiddenCost).toBeGreaterThan(0);
    expect(totals[OA].hiddenCost).toBe(0);              // org admin + super admin see everyone at the store
    expect(totals[SUPER].hiddenCost).toBe(0);
    await as('authenticated', TM);
    expect(await q(`SELECT * FROM public.get_schedule_hidden_labor($1::uuid, $2::date, $3::date)`, [LOC, TODAY, TODAY])).toEqual([]);
    await as('authenticated', ADMINX);
    expect(await q(`SELECT * FROM public.get_schedule_hidden_labor($1::uuid, $2::date, $3::date)`, [LOC, TODAY, TODAY])).toEqual([]);
    await as('anon');
    await expect(q(`SELECT * FROM public.get_schedule_hidden_labor($1::uuid, $2::date, $3::date)`, [LOC, TODAY, TODAY])).rejects.toThrow(/permission denied/);
    await asOwner();
    expect((await q(`SELECT prosecdef AS d, proconfig AS c FROM pg_proc WHERE proname = 'get_schedule_hidden_labor'`))[0]).toEqual({ d: true, c: ['search_path=public, pg_temp'] });
    await db.exec(`DELETE FROM scheduled_shifts WHERE schedule_id = '${sid.LOC}' AND user_id IN ('${ADMIN2}', '${OA2}', '${SUPER}', '${MULTI}', '${MGR}', '${SHM}', '${ADMIN}')`);
    await wipe();
  });

  it('punches, payroll_hours, labor_shifts, labor_cache and wage_history are untouched (data)', async () => {
    await asOwner();
    expect(await untouched()).toBe(beforeHash);
  });

  it('undo SQL restores the exact pre-0144 functions, removes everything 0144 added, and 0144 re-applies', async () => {
    await asOwner();
    await db.exec(UNDO);
    await db.exec(UNDO); // safe twice
    const left = await q(`SELECT proname FROM pg_proc WHERE proname LIKE '%salary%'
      UNION ALL SELECT proname FROM pg_proc WHERE proname LIKE '%wage_ladder%' OR proname LIKE '%can_view%'
      UNION ALL SELECT relname FROM pg_class WHERE relname LIKE 'employee_salary%'
      UNION ALL SELECT tgname FROM pg_trigger WHERE tgname LIKE '%salary%'
      UNION ALL SELECT policyname FROM pg_policies WHERE policyname LIKE '%ladder%'`);
    expect(left).toEqual([]);
    const fixtureMd5 = async (n: string) => {
      const t = FX(`${n}_pre0144.sql`);
      return (await q<{ m: string }>(`SELECT md5($1) AS m`, [t.slice(t.indexOf('AS $function$') + 13, t.lastIndexOf('$function$'))]))[0].m;
    };
    const names: Record<string, string> = { store_labor: '_store_labor', labor_pace_core: '_labor_pace_core', labor_scheduled_labor: '_labor_scheduled_labor', fill_labor_pace_scorecard: 'fill_labor_pace_scorecard', schedule_week_labor_check: '_schedule_week_labor_check' };
    for (const n of PRE) expect(await procSrc(names[n])).toBe(await fixtureMd5(n));
    for (const n of PRE_WAGE) expect(await procSrc(n)).toBe(await fixtureMd5(n));
    const ph = FX('payroll_hours_pre0144.sql');
    expect(await procSrc('payroll_hours')).toBe((await q<{ m: string }>(`SELECT md5($1) AS m`, [ph.slice(ph.indexOf('AS $$') + 5, ph.lastIndexOf('$$'))]))[0].m);
    expect(await procSrc('payroll_hours')).toBe('e69aac3b62309cebcfb57a1fd740769a'); // = the 0144 guard's live md5
    expect(await q(`SELECT proname FROM pg_proc WHERE proname IN ('_wage_for_labor', 'get_visible_wages_batch', 'get_schedule_hidden_labor')`)).toEqual([]);
    expect((await q(`SELECT policyname, qual FROM pg_policies WHERE tablename = 'wage_history'`)).map((r) => r.policyname))
      .toEqual(['Admins can view all wage history']);
    expect(await untouched()).toBe(beforeHash);
    expect(await snapshot()).toEqual(before);
    await addPayrollPeople();
    for (const c of PAY_CALLERS) expect(await payrollRows(c)).toEqual(payrollBefore[c]); // undo: payroll_hours back, Rate unmasked
    await dropPayrollPeople();
    await asOwner();
    await db.exec(MIGRATION);
    expect((await q(`SELECT 1 FROM employee_salary`)).length).toBe(0);
  });
});
