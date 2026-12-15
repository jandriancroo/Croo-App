// @vitest-environment node
// PGlite regression tests for RC-166 paid time off eligibility: 0164 (eligible dates), 0165 (save check +
// logged org-admin override), 0166 (approver overlap info). None of these are applied live.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const m0164 = readFileSync('drizzle/migrations/0164_paid_time_off_eligibility.sql', 'utf8');
const undo0164 = readFileSync('SHARED_WORKSPACE/undo/0164_paid_time_off_eligibility.down.sql', 'utf8');

export const PTO_BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users_stub (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.users_stub LIMIT 1 $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT SELECT ON auth.users_stub TO authenticated, anon;
CREATE TYPE public.app_role AS ENUM ('admin','manager','team_member','super_admin','org_admin','general_manager','shift_manager','brand_admin','fbc','shift_manager_in_training','scheduling_manager');
CREATE TABLE public.profiles (id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.organizations (id uuid primary key default gen_random_uuid());
CREATE TABLE public.locations (id uuid primary key default gen_random_uuid(), organization_id uuid, name text);
CREATE TABLE public.organization_members (user_id uuid, organization_id uuid, org_role text);
CREATE TABLE public.user_locations (user_id uuid, location_id uuid, unique(user_id, location_id));
CREATE TABLE public.labor_rules (location_id uuid primary key, pay_period_type text NOT NULL DEFAULT 'biweekly', pay_period_start_date date);
CREATE TABLE public.schedules (id uuid primary key default gen_random_uuid(), location_id uuid not null, is_published boolean default false,
  week_start_date date not null, week_end_date date not null, original_shifts_snapshot jsonb);
CREATE TABLE public.scheduled_shifts (id uuid primary key default gen_random_uuid(), schedule_id uuid, user_id uuid, shift_date date not null,
  start_time time not null default '09:00', end_time time not null default '17:00', is_phantom boolean not null default false, is_time_off boolean default false);
CREATE TABLE public.schedule_change_log (id uuid primary key default gen_random_uuid(), schedule_id uuid not null, change_type text not null,
  old_shift_data jsonb, new_shift_data jsonb, week_live boolean not null default true, undone_at timestamptz, user_id uuid);
ALTER TABLE public.schedule_change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.labor_rules ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.is_super_admin(_u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_u AND role='super_admin') $$;
-- Live has_role (supabase/migrations/20260804175041_*.sql)
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND (
    role = _role OR role = 'super_admin'
    OR (role = 'org_admin' AND _role IN ('admin','general_manager','shift_manager','manager','shift_manager_in_training'))
    OR (role = 'admin' AND _role IN ('general_manager','shift_manager','manager','shift_manager_in_training'))
    OR (role = 'shift_manager' AND _role = 'shift_manager_in_training')
    OR (role = 'shift_manager_in_training' AND _role = 'shift_manager'))) $$;
CREATE FUNCTION public.is_org_admin(_user_id uuid, _organization_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id=_user_id AND organization_id=_organization_id AND org_role='admin') $$;
CREATE FUNCTION public.has_location_access(_u uuid, _l uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.is_super_admin(_u) OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id=_u AND location_id=_l) OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id=l.organization_id WHERE l.id=_l AND om.user_id=_u AND om.org_role='admin') $$;
`;

let db: PGlite;
const P: Record<string, string> = {};
const L: Record<string, string> = {};
const q = async <T = any>(s: string, p: any[] = []) => (await db.query<T>(s, p)).rows;
async function as(name: string | null) {
  await db.exec('RESET ROLE; DELETE FROM auth.users_stub');
  if (name) await q('INSERT INTO auth.users_stub VALUES ($1)', [P[name]]);
  await db.exec('SET ROLE authenticated');
}
async function attempt(fn: () => Promise<unknown>) {
  try { await fn(); return 'ok'; } catch (e: any) { return 'refused: ' + e.message; }
}
async function schedule(loc: string, weekStart: string, published: boolean, snapshot: unknown = null) {
  await db.exec('RESET ROLE');
  const end = (await q<{ d: string }>("SELECT ($1::date + 6)::text AS d", [weekStart]))[0].d;
  return (await q<{ id: string }>('INSERT INTO schedules(location_id, is_published, week_start_date, week_end_date, original_shifts_snapshot) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [L[loc], published, weekStart, end, snapshot === null ? null : JSON.stringify(snapshot)]))[0].id;
}
async function eligible(caller: string, who: string, from: string, to: string) {
  await as(caller);
  const rows = await q<{ location_name: string; eligible_date: string }>(
    "SELECT location_name, eligible_date::text AS eligible_date FROM paid_time_off_eligible_dates($1, $2, $3)", [P[who], from, to]);
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.location_name] ||= []).push(r.eligible_date);
  return out;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(PTO_BASE);
  const orgA = (await q("INSERT INTO organizations DEFAULT VALUES RETURNING id"))[0].id;
  for (const [k, name] of [['mh', 'Mullica Hill'], ['sw', 'Sewell'], ['gt', 'Georgetown']] as const) {
    L[k] = (await q('INSERT INTO locations(organization_id, name) VALUES ($1,$2) RETURNING id', [orgA, name]))[0].id;
  }
  // Mullica Hill: biweekly from Mon 2026-11-30 (periods Nov 30-Dec 13, Dec 14-27). Sewell: weekly from Sun 2026-11-29.
  // Georgetown: no labor_rules row -> default biweekly anchor 2025-11-03 (Nov 30-Dec 13, Dec 14-27).
  await q("INSERT INTO labor_rules VALUES ($1,'biweekly','2026-11-30'), ($2,'weekly','2026-11-29')", [L.mh, L.sw]);
  const people: [string, string, string[]][] = [
    ['aidan', 'team_member', ['mh', 'sw', 'gt']], ['crewMH', 'team_member', ['mh']], ['mgrMH', 'manager', ['mh']], ['shiftMH', 'shift_manager', ['mh']],
  ];
  for (const [n, role, locs] of people) {
    P[n] = (await q('INSERT INTO profiles VALUES (gen_random_uuid(), $1) RETURNING id', [n + ' Name']))[0].id;
    await q('INSERT INTO user_roles VALUES ($1,$2)', [P[n], role]);
    for (const l of locs) await q('INSERT INTO user_locations VALUES ($1,$2)', [P[n], L[l]]);
  }
  // Mullica Hill, week of Nov 30 published: aidan works Wed Dec 2 -> whole period Nov 30-Dec 13 eligible at MH.
  const s1 = await schedule('mh', '2026-11-30', true);
  await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date) VALUES ($1,$2,'2026-12-02')", [s1, P.aidan]);
  // Mullica Hill, week of Dec 14 is a DRAFT with a shift for aidan + a draft-only log entry -> not eligible.
  const s2 = await schedule('mh', '2026-12-14', false);
  await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date) VALUES ($1,$2,'2026-12-15')", [s2, P.aidan]);
  await q("INSERT INTO schedule_change_log(schedule_id, change_type, new_shift_data, week_live) VALUES ($1,'added',$2,false)",
    [s2, JSON.stringify({ user_id: P.aidan, shift_date: '2026-12-16' })]);
  // Sewell weekly: week of Dec 6 published, aidan's shift was REMOVED after publishing (log, week_live) -> Dec 6-12 eligible.
  const s3 = await schedule('sw', '2026-12-06', true);
  await q("INSERT INTO schedule_change_log(schedule_id, change_type, old_shift_data, week_live) VALUES ($1,'removed',$2,true)",
    [s3, JSON.stringify({ user_id: P.aidan, shift_date: '2026-12-08', is_phantom: false })]);
  // Sewell week of Nov 29: only a time-off shift and a phantom shift -> not eligible. An undone add -> not eligible.
  const s4 = await schedule('sw', '2026-11-29', true);
  await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, is_time_off) VALUES ($1,$2,'2026-11-30',true)", [s4, P.aidan]);
  await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, is_phantom) VALUES ($1,$2,'2026-12-01',true)", [s4, P.aidan]);
  await q("INSERT INTO schedule_change_log(schedule_id, change_type, new_shift_data, week_live, undone_at) VALUES ($1,'added',$2,true,now())",
    [s4, JSON.stringify({ user_id: P.aidan, shift_date: '2026-12-02' })]);
  // Georgetown week of Dec 14: published then withdrawn (unpublished now); aidan is in the ORIGINAL snapshot -> Dec 14-27 eligible.
  await schedule('gt', '2026-12-14', false, [{ id: crypto.randomUUID(), user_id: P.aidan, shift_date: '2026-12-18', is_phantom: false, is_time_off: false }]);
  // Reassigned on a live week: Mullica Hill week of Dec 21 (draft now), log says shift moved from crewMH to someone else while live.
  const s5 = await schedule('mh', '2026-12-21', false);
  await q("INSERT INTO schedule_change_log(schedule_id, change_type, old_shift_data, new_shift_data, week_live) VALUES ($1,'reassigned',$2,$3,true)",
    [s5, JSON.stringify({ user_id: P.crewMH, shift_date: '2026-12-22' }), JSON.stringify({ user_id: P.mgrMH, shift_date: '2026-12-22' })]);

  await db.exec(m0164);
  await db.exec(m0164); // idempotent
});

describe('0164 grants', () => {
  it('only paid_time_off_eligible_dates is callable by authenticated; helpers are internal; definer with fixed search_path', async () => {
    await db.exec('RESET ROLE');
    const rows = await q<{ sig: string; anon: boolean; authd: boolean; definer: boolean; cfg: string[] | null }>(`
      SELECT p.oid::regprocedure::text AS sig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authd, p.prosecdef AS definer, p.proconfig AS cfg
      FROM pg_proc p WHERE p.proname IN ('_pay_period_bounds','_store_pay_period','_paid_time_off_published_shift_dates',
        '_paid_time_off_date_eligible','paid_time_off_eligible_dates') ORDER BY 1`);
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.anon).toBe(false);
      expect((r.cfg || []).join(',')).toMatch(/search_path=public, ?pg_temp/);
      const pub = r.sig.startsWith('paid_time_off_eligible_dates');
      expect(r.authd).toBe(pub);
      expect(r.definer).toBe(pub);
    }
  });
});

describe('pay period math', () => {
  it('weekly / biweekly / semimonthly / monthly / default', async () => {
    await db.exec('RESET ROLE');
    const b = async (t: string | null, a: string | null, d: string) =>
      (await q<{ s: string; e: string }>('SELECT period_start::text s, period_end::text e FROM _pay_period_bounds($1,$2,$3)', [t, a, d]))[0];
    expect(await b('biweekly', '2025-12-08', '2026-12-11')).toEqual({ s: '2026-12-07', e: '2026-12-20' });
    expect(await b('biweekly', null, '2026-12-11')).toEqual({ s: '2026-11-30', e: '2026-12-13' });
    expect(await b(null, null, '2026-12-11')).toEqual({ s: '2026-11-30', e: '2026-12-13' });
    expect(await b('weekly', '2026-11-29', '2026-12-12')).toEqual({ s: '2026-12-06', e: '2026-12-12' });
    expect(await b('weekly', '2026-11-29', '2026-11-28')).toEqual({ s: '2026-11-22', e: '2026-11-28' }); // before the anchor
    expect(await b('semimonthly', null, '2026-02-15')).toEqual({ s: '2026-02-01', e: '2026-02-15' });
    expect(await b('semimonthly', null, '2026-02-16')).toEqual({ s: '2026-02-16', e: '2026-02-28' });
    expect(await b('monthly', null, '2028-02-10')).toEqual({ s: '2028-02-01', e: '2028-02-29' });
  });
});

describe('eligible dates', () => {
  it('the person sees each store\'s eligible dates by that store\'s own pay period', async () => {
    const r = await eligible('aidan', 'aidan', '2026-11-29', '2026-12-27');
    // MH: published shift Dec 2 -> Nov 30..Dec 13. Draft week (Dec 14-27) not eligible; reassigned entry is crewMH's, not aidan's.
    expect(r['Mullica Hill'][0]).toBe('2026-11-30');
    expect(r['Mullica Hill'].at(-1)).toBe('2026-12-13');
    expect(r['Mullica Hill']).toHaveLength(14);
    // Sewell weekly: removed-after-publish shift Dec 8 -> Dec 6..12 only. Time-off / phantom / undone entries don't count.
    expect(r['Sewell']).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
    // Georgetown default biweekly: original publish snapshot Dec 18 -> Dec 14..27.
    expect(r['Georgetown'][0]).toBe('2026-12-14');
    expect(r['Georgetown']).toHaveLength(14);
  });
  it('a removed-while-live shift counts for the person it was taken from (reassigned old_shift_data)', async () => {
    const r = await eligible('crewMH', 'crewMH', '2026-12-14', '2026-12-27');
    expect(r['Mullica Hill']).toHaveLength(14);
  });
  it('pay period settings are read live (changing the store setting changes the answer)', async () => {
    await db.exec('RESET ROLE');
    await q("UPDATE labor_rules SET pay_period_type='monthly' WHERE location_id=$1", [L.sw]);
    const r = await eligible('aidan', 'aidan', '2026-12-01', '2026-12-31');
    expect(r['Sewell']).toHaveLength(31);
    await db.exec('RESET ROLE');
    await q("UPDATE labor_rules SET pay_period_type='weekly' WHERE location_id=$1", [L.sw]);
  });
  it('managers see only stores they can access; team members and shift managers get nothing for someone else', async () => {
    const m = await eligible('mgrMH', 'aidan', '2026-11-29', '2026-12-27');
    expect(Object.keys(m)).toEqual(['Mullica Hill']);
    expect(await eligible('crewMH', 'aidan', '2026-11-29', '2026-12-27')).toEqual({});
    expect(await eligible('shiftMH', 'aidan', '2026-11-29', '2026-12-27')).toEqual({});
  });
  it('anonymous and bad ranges are refused; internal helpers are not callable', async () => {
    await as(null);
    expect(await attempt(() => q('SELECT * FROM paid_time_off_eligible_dates($1, $2, $3)', [P.aidan, '2026-12-01', '2026-12-02']))).toMatch(/Not authenticated/);
    await as('aidan');
    expect(await attempt(() => q('SELECT * FROM paid_time_off_eligible_dates($1, $2, $3)', [P.aidan, '2026-12-02', '2026-12-01']))).toMatch(/valid date range/);
    expect(await attempt(() => q('SELECT * FROM paid_time_off_eligible_dates($1, $2, $3)', [P.aidan, '2025-01-01', '2026-12-01']))).toMatch(/400 days/);
    expect(await attempt(() => q('SELECT _paid_time_off_date_eligible($1, $2, $3)', [P.aidan, L.mh, '2026-12-02']))).toMatch(/permission denied/);
    expect(await attempt(() => q('SELECT * FROM _paid_time_off_published_shift_dates($1, $2, $3, $4)', [P.aidan, L.mh, '2026-12-01', '2026-12-31']))).toMatch(/permission denied/);
  });
  it('anon role cannot execute the function at all', async () => {
    await db.exec('RESET ROLE; SET ROLE anon');
    expect(await attempt(() => q('SELECT * FROM paid_time_off_eligible_dates($1, $2, $3)', [P.aidan, '2026-12-01', '2026-12-02']))).toMatch(/permission denied/);
    await db.exec('RESET ROLE');
  });
});

describe('0164 undo', () => {
  it('drops every 0164 function and can be re-applied', async () => {
    await db.exec('RESET ROLE');
    await db.exec(undo0164);
    const n = (await q<{ n: number }>("SELECT count(*)::int n FROM pg_proc WHERE proname IN ('_pay_period_bounds','_store_pay_period','_paid_time_off_published_shift_dates','_paid_time_off_date_eligible','paid_time_off_eligible_dates')"))[0].n;
    expect(n).toBe(0);
    await db.exec(m0164);
    expect((await eligible('aidan', 'aidan', '2026-12-06', '2026-12-12'))['Sewell']).toHaveLength(7);
  });
});
