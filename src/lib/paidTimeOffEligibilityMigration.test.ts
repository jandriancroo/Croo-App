// @vitest-environment node
// PGlite regression tests for RC-166 paid time off eligibility: 0164 (eligible dates), 0165 (save check +
// logged org-admin override), 0166 (approver overlap info). None of these are applied live.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const m0164 = readFileSync('drizzle/migrations/0164_paid_time_off_eligibility.sql', 'utf8');
const undo0164 = readFileSync('SHARED_WORKSPACE/undo/0164_paid_time_off_eligibility.down.sql', 'utf8');
const m0165 = readFileSync('drizzle/migrations/0165_paid_time_off_save_check.sql', 'utf8');
const undo0165 = readFileSync('SHARED_WORKSPACE/undo/0165_paid_time_off_save_check.down.sql', 'utf8');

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
CREATE TABLE public.availability_requests (id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(id),
  location_id uuid references locations(id), status text not null default 'pending', request_type text not null, time_scope text not null default 'full_day',
  start_date date not null, end_date date, start_time time, end_time time, hours_requested numeric(5,2) not null default 0, notes text,
  reviewed_by uuid, reviewed_at timestamptz, denial_reason text, edited_by uuid, edited_at timestamptz);
ALTER TABLE public.availability_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.availability_requests TO authenticated;
CREATE FUNCTION public.has_location_access(_u uuid, _l uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.is_super_admin(_u) OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id=_u AND location_id=_l) OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id=l.organization_id WHERE l.id=_l AND om.user_id=_u AND om.org_role='admin') $$;
-- Live availability_requests policies (20251204061014_*: insert/select; 0162 update shape)
CREATE POLICY "Users can view availability requests at their locations" ON public.availability_requests FOR SELECT USING (has_location_access(auth.uid(), location_id));
CREATE POLICY "Users can create availability requests at their locations" ON public.availability_requests FOR INSERT WITH CHECK (auth.uid() = user_id AND has_location_access(auth.uid(), location_id));
CREATE POLICY "Users can update own pending requests" ON public.availability_requests FOR UPDATE USING (auth.uid() = user_id AND status = 'pending');
CREATE POLICY "Admins can update requests at their locations" ON public.availability_requests FOR UPDATE USING ((has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'manager')) AND has_location_access(auth.uid(), location_id));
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

async function seed() {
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
    ['orgAdmin', 'org_admin', ['mh']], ['omAdmin', 'admin', []], ['brandAdmin', 'brand_admin', ['mh']], ['adminMH', 'admin', ['mh']],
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

  await q("INSERT INTO organization_members VALUES ($1,$2,'admin')", [P.omAdmin, orgA]);
  await db.exec(m0164);
  await db.exec(m0164); // idempotent
}
beforeAll(seed);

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

// ---------------------------------------------------------------------------------------------------------------
// 0165: save check + logged org-admin override
// ---------------------------------------------------------------------------------------------------------------
async function insertReq(who: string, loc: string, start: string, end: string | null = null, type = 'paid') {
  await as(who);
  return attempt(() => q("INSERT INTO availability_requests(user_id, location_id, request_type, start_date, end_date) VALUES ($1,$2,$3,$4,$5)",
    [P[who], L[loc], type, start, end]));
}
async function override(caller: string, who: string, loc: string, start: string, end: string | null, reason: string | null, scope = 'full_day') {
  await as(caller);
  return attempt(() => q('SELECT submit_paid_time_off_override($1,$2,$3,$4,$5,NULL,NULL,8,NULL,$6) AS id', [P[who], L[loc], scope, start, end, reason]));
}
async function overrides() {
  await db.exec('RESET ROLE');
  return q<{ employee_id: string; overridden_by: string; reason: string; dates: string; on_behalf: boolean; action: string; request_id: string }>(
    "SELECT employee_id, overridden_by, reason, array_to_string(ineligible_dates, ',') AS dates, on_behalf, action, request_id FROM paid_time_off_overrides ORDER BY created_at, id");
}

describe('0165 save check', () => {
  beforeAll(async () => {
    await seed();
    await db.exec(m0165);
    await db.exec(m0165); // idempotent
  });

  it('grants: audit table is read-only for clients; trigger function not callable; override function authenticated-only definer', async () => {
    await db.exec('RESET ROLE');
    const t = (await q<any>(`SELECT has_table_privilege('authenticated','public.paid_time_off_overrides','SELECT') s,
      has_table_privilege('authenticated','public.paid_time_off_overrides','INSERT') i, has_table_privilege('authenticated','public.paid_time_off_overrides','UPDATE') u,
      has_table_privilege('authenticated','public.paid_time_off_overrides','DELETE') d, has_table_privilege('authenticated','public.paid_time_off_overrides','TRUNCATE') tr,
      has_table_privilege('anon','public.paid_time_off_overrides','SELECT') anon_s`))[0];
    expect(t).toEqual({ s: true, i: false, u: false, d: false, tr: false, anon_s: false });
    const f = await q<any>(`SELECT p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') authd,
      p.prosecdef definer, array_to_string(p.proconfig, ',') cfg FROM pg_proc p
      WHERE p.proname IN ('enforce_paid_time_off_eligibility','submit_paid_time_off_override','_paid_time_off_can_override') ORDER BY 1`);
    expect(f.map((r: any) => [r.proname, r.anon, r.authd, r.definer])).toEqual([
      ['_paid_time_off_can_override', false, false, false],
      ['enforce_paid_time_off_eligibility', false, false, true],
      ['submit_paid_time_off_override', false, true, true],
    ]);
    for (const r of f) expect(r.cfg).toMatch(/search_path=public, ?pg_temp/);
  });

  it('eligible paid request saves; ineligible is refused with the store and dates; unpaid is never checked', async () => {
    expect(await insertReq('aidan', 'mh', '2026-12-02')).toBe('ok');
    expect(await insertReq('aidan', 'mh', '2026-12-15')).toMatch(/Not eligible for paid time off at Mullica Hill on Dec 15, 2026: no published shift/);
    // Spans two Mullica Hill pay periods: checked per day, only the second period's days are named.
    const r = await insertReq('aidan', 'mh', '2026-12-12', '2026-12-15');
    expect(r).toMatch(/Dec 14, 2026; Dec 15, 2026/);
    expect(r).not.toMatch(/Dec 12/);
    expect(await insertReq('aidan', 'mh', '2026-12-15', null, 'unpaid')).toBe('ok');
    // Same day is fine at the store where it qualifies (Georgetown, original snapshot).
    expect(await insertReq('aidan', 'gt', '2026-12-16')).toBe('ok');
    expect(await overrides()).toEqual([]);
  });

  it('approving / denying an existing ineligible request is not blocked; changing its dates is checked', async () => {
    await db.exec('RESET ROLE; DELETE FROM auth.users_stub'); // back-end insert (no signed-in user) is not checked
    const id = (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date) VALUES ($1,$2,'paid','2026-12-20') RETURNING id", [P.aidan, L.mh]))[0].id;
    await as('mgrMH');
    expect(await attempt(() => q("UPDATE availability_requests SET status='approved', reviewed_by=$2 WHERE id=$1", [id, P.mgrMH]))).toBe('ok');
    await db.exec('RESET ROLE');
    const id2 = (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date) VALUES ($1,$2,'paid','2026-12-03') RETURNING id", [P.aidan, L.mh]))[0].id;
    await as('aidan');
    expect(await attempt(() => q("UPDATE availability_requests SET notes='x' WHERE id=$1", [id2]))).toBe('ok');
    expect(await attempt(() => q("UPDATE availability_requests SET start_date='2026-12-21' WHERE id=$1", [id2]))).toMatch(/Not eligible/);
    expect(await attempt(() => q("UPDATE availability_requests SET request_type='unpaid', start_date='2026-12-21' WHERE id=$1", [id2]))).toBe('ok');
    expect(await attempt(() => q("UPDATE availability_requests SET request_type='paid' WHERE id=$1", [id2]))).toMatch(/Not eligible/);
  });

  it('org admin override with a reason is saved pending and logged (who, when, why, which request, which dates)', async () => {
    expect(await override('orgAdmin', 'aidan', 'mh', '2026-12-22', null, '  Covered a closing shift off-schedule  ')).toBe('ok');
    const log = await overrides();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ employee_id: P.aidan, overridden_by: P.orgAdmin, reason: 'Covered a closing shift off-schedule', dates: '2026-12-22', on_behalf: true, action: 'insert' });
    await db.exec('RESET ROLE');
    const req = (await q<any>('SELECT status, request_type, location_id FROM availability_requests WHERE id=$1', [log[0].request_id]))[0];
    expect(req).toEqual({ status: 'pending', request_type: 'paid', location_id: L.mh });
  });

  it('organization_members admin may override; creating for someone else is logged even when every day qualifies', async () => {
    expect(await override('omAdmin', 'aidan', 'mh', '2026-12-04', null, 'Entered for Aidan at his request')).toBe('ok');
    const last = (await overrides()).at(-1)!;
    expect(last).toMatchObject({ overridden_by: P.omAdmin, dates: '', on_behalf: true });
  });

  it('override refused: no reason, too long, not an org admin (manager, store admin, brand admin), person not at that store, anon', async () => {
    const before = (await overrides()).length;
    expect(await override('orgAdmin', 'aidan', 'mh', '2026-12-23', null, '   ')).toMatch(/reason is required/);
    expect(await override('orgAdmin', 'aidan', 'mh', '2026-12-23', null, 'x'.repeat(501))).toMatch(/500 characters/);
    expect(await override('mgrMH', 'aidan', 'mh', '2026-12-23', null, 'please')).toMatch(/Only an org admin/);
    expect(await override('adminMH', 'aidan', 'mh', '2026-12-23', null, 'please')).toMatch(/Only an org admin/);
    expect(await override('brandAdmin', 'aidan', 'mh', '2026-12-23', null, 'please')).toMatch(/Only an org admin/);
    expect(await override('orgAdmin', 'crewMH', 'sw', '2026-12-23', null, 'please')).toMatch(/Only an org admin|not assigned/);
    expect(await override('omAdmin', 'crewMH', 'sw', '2026-12-23', null, 'please')).toMatch(/not assigned to this store/);
    await db.exec('RESET ROLE; DELETE FROM auth.users_stub; SET ROLE anon');
    expect(await attempt(() => q("SELECT submit_paid_time_off_override($1,$2,'full_day','2026-12-23',NULL,NULL,NULL,8,NULL,'x')", [P.aidan, L.mh]))).toMatch(/permission denied/);
    expect((await overrides()).length).toBe(before);
  });

  it('a non-admin who sets the override setting by hand is still refused (the trigger re-checks the caller)', async () => {
    await as('aidan');
    const r = await attempt(async () => {
      await db.exec('BEGIN');
      try {
        await q("SELECT set_config('croo.pto_override_reason', 'trust me', true)");
        await q("INSERT INTO availability_requests(user_id, location_id, request_type, start_date) VALUES ($1,$2,'paid','2026-12-24')", [P.aidan, L.mh]);
        await db.exec('COMMIT');
      } catch (e) { await db.exec('ROLLBACK'); throw e; }
    });
    expect(r).toMatch(/Only an org admin/);
  });

  it('clients cannot write the audit table; store managers can read it, team members cannot', async () => {
    await as('orgAdmin');
    expect(await attempt(() => q("INSERT INTO paid_time_off_overrides(request_id, employee_id, overridden_by, reason, action) VALUES (gen_random_uuid(), $1, $1, 'x', 'insert')", [P.orgAdmin]))).toMatch(/permission denied/);
    expect(await attempt(() => q('DELETE FROM paid_time_off_overrides'))).toMatch(/permission denied/);
    await as('mgrMH');
    expect((await q('SELECT 1 FROM paid_time_off_overrides')).length).toBeGreaterThan(0);
    await as('crewMH');
    expect((await q('SELECT 1 FROM paid_time_off_overrides')).length).toBe(0);
    await as('aidan');
    expect((await q('SELECT 1 FROM paid_time_off_overrides')).length).toBe(0);
  });

  it('Andy fix: a manager cannot park an ineligible paid request as denied/withdrawn and then flip it to pending', async () => {
    // aidan: Dec 2 shift -> Nov 30-Dec 13 eligible; Dec 14-27 (draft week only) not eligible.
    // Manager inserts the row already 'denied'/'withdrawn' (allowed: those statuses are never counted).
    const mk = async (status: string, day: string, who = 'aidan') => {
      await as(who);
      return (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date, status) VALUES ($1,$2,'paid',$3,$4) RETURNING id",
        [P[who], L.mh, day, status]))[0].id;
    };
    const flip = async (id: string, status: string) => {
      await as('mgrMH');
      try { await q('UPDATE availability_requests SET status=$2 WHERE id=$1', [id, status]); return 'ok'; }
      catch (e: any) { return e.code + ' ' + e.message; }
    };
    const statusOf = async (id: string) => { await db.exec('RESET ROLE'); return (await q<{ status: string }>('SELECT status FROM availability_requests WHERE id=$1', [id]))[0].status; };
    // Trigger now also fires on status changes.
    await db.exec('RESET ROLE');
    const cols = (await q<{ c: string }>(`SELECT string_agg(a.attname, ',' ORDER BY a.attname) c FROM pg_trigger t JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr)
      WHERE t.tgname = 'trg_paid_time_off_eligibility'`))[0].c;
    expect(cols).toBe('end_date,location_id,request_type,start_date,status,user_id');

    // Dec 15 at Mullica Hill: no published shift for aidan in that period -> ineligible.
    const bad = await mk('denied', '2026-12-15');
    expect(await flip(bad, 'pending')).toMatch(/^23514 Not eligible for paid time off at Mullica Hill on Dec 15, 2026/);
    expect(await statusOf(bad)).toBe('denied');
    expect(await flip(bad, 'approved')).toMatch(/^23514/);
    const badW = await mk('withdrawn', '2026-12-16');
    expect(await flip(badW, 'pending')).toMatch(/^23514/);

    // Eligible day (aidan worked Dec 2 -> period Nov 30-Dec 13 eligible): flip passes.
    const good = await mk('denied', '2026-12-03');
    expect(await flip(good, 'pending')).toBe('ok');
    expect(await statusOf(good)).toBe('pending');

    // Normal decisions on a pending request are never blocked (even an ineligible one).
    await db.exec('RESET ROLE; DELETE FROM auth.users_stub');
    const p1 = (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date) VALUES ($1,$2,'paid','2026-12-17') RETURNING id", [P.aidan, L.mh]))[0].id;
    const p2 = (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date) VALUES ($1,$2,'paid','2026-12-18') RETURNING id", [P.aidan, L.mh]))[0].id;
    expect(await flip(p1, 'approved')).toBe('ok');
    expect(await flip(p2, 'denied')).toBe('ok');
    expect(await flip(p2, 'withdrawn')).toBe('ok'); // denied -> withdrawn stays unchecked

    // No signed-in user (service role / back-end jobs): the reopen passes.
    await db.exec('RESET ROLE; DELETE FROM auth.users_stub');
    expect(await attempt(() => q("UPDATE availability_requests SET status='pending' WHERE id=$1", [bad]))).toBe('ok');
    expect(await statusOf(bad)).toBe('pending');
  });

  it('undo removes the check and keeps the history (renamed, no client access); re-apply works', async () => {
    await db.exec('RESET ROLE');
    const n = (await overrides()).length;
    await db.exec(undo0165);
    expect(await insertReq('aidan', 'mh', '2026-12-26')).toBe('ok');
    await db.exec('RESET ROLE');
    expect((await q<{ n: number }>('SELECT count(*)::int n FROM paid_time_off_overrides_archived_0165'))[0].n).toBe(n);
    expect((await q<any>("SELECT has_table_privilege('authenticated','public.paid_time_off_overrides_archived_0165','SELECT') s"))[0].s).toBe(false);
    await db.exec(m0165);
    expect(await insertReq('aidan', 'mh', '2026-12-25')).toMatch(/Not eligible/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 0166: approver overlap info (needs 0162)
// ---------------------------------------------------------------------------------------------------------------
const m0162 = readFileSync('drizzle/migrations/0162_multistore_time_off_requests.sql', 'utf8');
const m0166 = readFileSync('drizzle/migrations/0166_time_off_request_overlaps.sql', 'utf8');
const undo0166 = readFileSync('SHARED_WORKSPACE/undo/0166_time_off_request_overlaps.down.sql', 'utf8');

describe('0166 overlap info', () => {
  let req: string;
  beforeAll(async () => {
    await seed();
    await db.exec(`
      ALTER TABLE public.availability_requests ADD COLUMN withdrawn_by uuid, ADD COLUMN withdrawn_at timestamptz, ADD COLUMN status_before_withdraw text;
      CREATE FUNCTION public.has_role_or_higher(_u uuid, _min text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.has_role(_u, 'shift_manager') $$;
      CREATE FUNCTION public.availability_approval_role_rank(_role app_role) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 1 $$;
    `);
    await db.exec(m0162);
    await db.exec(m0166);
    await db.exec(m0166); // idempotent
    // Another org with a store aidan also works at (must never show).
    const orgB = (await q("INSERT INTO organizations DEFAULT VALUES RETURNING id"))[0].id;
    L.ob = (await q("INSERT INTO locations(organization_id, name) VALUES ($1,'Other Org') RETURNING id", [orgB]))[0].id;
    await q('INSERT INTO user_locations VALUES ($1,$2)', [P.aidan, L.ob]);
    P.mgrSW = (await q("INSERT INTO profiles VALUES (gen_random_uuid(), 'mgrSW') RETURNING id"))[0].id;
    await q("INSERT INTO user_roles VALUES ($1,'manager')", [P.mgrSW]);
    await q('INSERT INTO user_locations VALUES ($1,$2)', [P.mgrSW, L.sw]);
    await db.exec('DELETE FROM auth.users_stub');
    const ins = async (loc: string | null, type: string, s: string, e: string | null, status = 'pending') =>
      (await q<{ id: string }>("INSERT INTO availability_requests(user_id, location_id, request_type, start_date, end_date, status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [P.aidan, loc ? L[loc] : null, type, s, e, status]))[0].id;
    req = await ins('mh', 'paid', '2026-12-08', '2026-12-10');
    await ins('sw', 'unpaid', '2026-12-10', '2026-12-12', 'approved');   // overlaps Dec 10
    await ins(null, 'unpaid', '2026-12-09', null);                        // person-level, overlaps Dec 9
    await ins('sw', 'unpaid', '2026-12-08', null, 'denied');             // denied: ignored
    await ins('ob', 'unpaid', '2026-12-08', null);                        // other org: ignored
    const sw = await schedule('sw', '2026-12-06', true);
    await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, start_time, end_time) VALUES ($1,$2,'2026-12-09','10:00','16:00')", [sw, P.aidan]);
    await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date, is_time_off) VALUES ($1,$2,'2026-12-08',true)", [sw, P.aidan]); // time off: ignored
    const ob = await schedule('ob', '2026-12-06', true);
    await q("INSERT INTO scheduled_shifts(schedule_id, user_id, shift_date) VALUES ($1,$2,'2026-12-09')", [ob, P.aidan]);     // other org: ignored
  });

  const overlaps = async (who: string) => {
    await as(who);
    return (await q<any>("SELECT kind, location_name, overlap_date::text d, status, request_type FROM time_off_request_overlaps($1)", [req]))
      .map((r) => [r.kind, r.location_name, r.d, r.status, r.request_type].join('|'));
  };

  it('authenticated only, definer, fixed search_path', async () => {
    await db.exec('RESET ROLE');
    const r = (await q<any>(`SELECT has_function_privilege('anon', p.oid, 'EXECUTE') anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') authd,
      p.prosecdef definer, array_to_string(p.proconfig, ',') cfg FROM pg_proc p WHERE p.proname = 'time_off_request_overlaps'`))[0];
    expect(r).toMatchObject({ anon: false, authd: true, definer: true });
    expect(r.cfg).toMatch(/search_path=public, ?pg_temp/);
  });

  it('manager at the request store sees other time off and shifts at any of the person\'s same-org stores, per day', async () => {
    expect(await overlaps('mgrMH')).toEqual([
      'shift|Sewell|2026-12-09|published|',
      'time_off||2026-12-09|pending|unpaid',
      'time_off|Sewell|2026-12-10|approved|unpaid',
    ]);
  });

  it('manager at another of the person\'s stores (same org) sees it too; the requester sees their own', async () => {
    expect(await overlaps('mgrSW')).toHaveLength(3);
    expect(await overlaps('aidan')).toHaveLength(3);
  });

  it('team members and shift managers at the store get nothing', async () => {
    expect(await overlaps('crewMH')).toEqual([]);
    expect(await overlaps('shiftMH')).toEqual([]);
  });

  it('undo drops it; re-apply works', async () => {
    await db.exec('RESET ROLE');
    await db.exec(undo0166);
    expect((await q<{ n: number }>("SELECT count(*)::int n FROM pg_proc WHERE proname='time_off_request_overlaps'"))[0].n).toBe(0);
    await db.exec(m0166);
    expect(await overlaps('mgrMH')).toHaveLength(3);
  });
});
