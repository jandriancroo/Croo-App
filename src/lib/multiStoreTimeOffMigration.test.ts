// @vitest-environment node
// PGlite regression tests for RC-147 multi-store time off: 0162 (Andy-reviewed) + 0163 (app support).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const m0162 = readFileSync('drizzle/migrations/0162_multistore_time_off_requests.sql', 'utf8');
const m0163 = readFileSync('drizzle/migrations/0163_multistore_time_off_app.sql', 'utf8');
const undo0163 = readFileSync('SHARED_WORKSPACE/undo/0163_multistore_time_off_app.down.sql', 'utf8');

const BASE = `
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
CREATE TABLE public.location_settings (location_id uuid primary key, blackout_dates text[]);
CREATE TABLE public.organization_members (user_id uuid, organization_id uuid, org_role text);
CREATE TABLE public.user_locations (user_id uuid, location_id uuid, unique(user_id, location_id));
CREATE FUNCTION public.is_super_admin(_u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_u AND role='super_admin') $$;
CREATE FUNCTION public.has_role(_u uuid, _r app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_u AND (role=_r OR (_r='admin' AND role IN ('super_admin','org_admin')) OR (_r='manager' AND role IN ('admin','org_admin','super_admin','general_manager')))) $$;
CREATE FUNCTION public.has_role_or_higher(_u uuid, _min text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_u AND role::text = ANY (CASE _min WHEN 'shift_manager' THEN ARRAY['shift_manager','manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin'] ELSE ARRAY['super_admin'] END)) $$;
CREATE FUNCTION public.has_location_access(_u uuid, _l uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT public.is_super_admin(_u) OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id=_u AND location_id=_l) OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id=l.organization_id WHERE l.id=_l AND om.user_id=_u AND om.org_role='admin') $$;
CREATE FUNCTION public.availability_approval_role_rank(_role app_role) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT CASE _role::text WHEN 'super_admin' THEN 0 WHEN 'org_admin' THEN 3 WHEN 'admin' THEN 4 WHEN 'manager' THEN 5 WHEN 'shift_manager' THEN 6 WHEN 'scheduling_manager' THEN 8 ELSE 9 END $$;
CREATE TABLE public.availability_requests (id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(id), location_id uuid references locations(id), status text not null default 'pending', start_date date, end_date date, start_time time, end_time time, request_type text, reviewed_by uuid, reviewed_at timestamptz, edited_by uuid, edited_at timestamptz, withdrawn_by uuid, withdrawn_at timestamptz, status_before_withdraw text, denial_reason text);
ALTER TABLE public.availability_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.availability_requests TO authenticated;
CREATE POLICY "Users can view availability requests at their locations" ON public.availability_requests FOR SELECT USING (has_location_access(auth.uid(), location_id));
CREATE POLICY "Admins can update requests at their locations" ON public.availability_requests FOR UPDATE USING (has_location_access(auth.uid(), location_id) AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'manager')));
-- Pre-0163 withdraw (supabase/migrations/20260924175244_*.sql)
CREATE FUNCTION public.withdraw_availability_request(_request_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$ BEGIN RETURN; END $f$;
`;

let db: PGlite;
const P: Record<string, string> = {};
const L: Record<string, string> = {};
const q = async <T = any>(s: string, p: any[] = []) => (await db.query<T>(s, p)).rows;
async function as(name: string | null, role = 'authenticated') {
  await db.exec('RESET ROLE; DELETE FROM auth.users_stub');
  if (name) await q('INSERT INTO auth.users_stub VALUES ($1)', [P[name]]);
  await db.exec('SET ROLE ' + role);
}
async function newReq(user: string, loc: string, start = '2026-12-24', end: string | null = '2026-12-26') {
  await db.exec('RESET ROLE');
  return (await q<{ id: string }>(
    "INSERT INTO availability_requests(user_id, location_id, start_date, end_date, request_type) VALUES ($1,$2,$3,$4,'unpaid') RETURNING id",
    [P[user], L[loc], start, end],
  ))[0].id;
}
async function attempt(fn: () => Promise<unknown>) {
  try { await fn(); return 'ok'; } catch (e: any) { return 'refused: ' + e.message; }
}
async function audit(id: string) {
  await db.exec('RESET ROLE');
  return q<{ action: string; by: string; loc: string }>(
    'SELECT action, decided_by AS by, decision_location_id AS loc FROM time_off_request_decisions WHERE request_id=$1 ORDER BY decided_at', [id]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  const orgA = (await q("INSERT INTO organizations DEFAULT VALUES RETURNING id"))[0].id;
  const orgB = (await q("INSERT INTO organizations DEFAULT VALUES RETURNING id"))[0].id;
  for (const [k, name, org] of [['mh', 'Mullica Hill', orgA], ['sw', 'Sewell', orgA], ['other', 'Other Org Store', orgB]] as const) {
    L[k] = (await q('INSERT INTO locations(organization_id, name) VALUES ($1,$2) RETURNING id', [org, name]))[0].id;
  }
  await q("INSERT INTO location_settings VALUES ($1, ARRAY['2026-12-25','2027-01-01']), ($2, ARRAY['2026-12-24']), ($3, ARRAY['2026-12-24'])", [L.sw, L.mh, L.other]);
  const people: [string, string, string[]][] = [
    ['aidan', 'team_member', ['mh', 'sw', 'other']], ['mgrMH', 'manager', ['mh']], ['mgrSW', 'manager', ['sw']],
    ['shiftSW', 'shift_manager', ['sw']], ['crewSW', 'team_member', ['sw']], ['schedSW', 'scheduling_manager', ['sw']],
    ['mgrOther', 'manager', ['other']],
  ];
  for (const [n, role, locs] of people) {
    P[n] = (await q('INSERT INTO profiles VALUES (gen_random_uuid(), $1) RETURNING id', [n + ' Name']))[0].id;
    await q('INSERT INTO user_roles VALUES ($1,$2)', [P[n], role]);
    for (const l of locs) await q('INSERT INTO user_locations VALUES ($1,$2)', [P[n], L[l]]);
  }
  await db.exec(m0162);
  await db.exec(m0163);
  await db.exec(m0163); // idempotent
});

describe('0163 grants', () => {
  it('old 1-arg withdraw is gone; new functions are authenticated-only', async () => {
    await db.exec('RESET ROLE');
    const rows = await q<{ sig: string; anon: boolean; authd: boolean; definer: boolean; cfg: string[] | null }>(`
      SELECT p.oid::regprocedure::text AS sig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authd, p.prosecdef AS definer, p.proconfig AS cfg
      FROM pg_proc p WHERE p.proname IN ('withdraw_availability_request','decide_time_off_request','time_off_request_store_info')
      ORDER BY 1`);
    expect(rows.map((r) => r.sig)).toEqual([
      'decide_time_off_request(uuid,text,uuid,text)',
      'time_off_request_store_info(uuid[])',
      'withdraw_availability_request(uuid,uuid)',
    ]);
    for (const r of rows) {
      expect(r.anon).toBe(false);
      expect(r.authd).toBe(true);
      expect((r.cfg || []).join(',')).toMatch(/search_path=public, ?pg_temp/);
    }
    expect(rows.find((r) => r.sig.startsWith('decide'))!.definer).toBe(false); // invoker: caller's RLS applies
    expect(rows.find((r) => r.sig.startsWith('withdraw'))!.definer).toBe(true);
    expect(rows.find((r) => r.sig.startsWith('time_off_request_store_info'))!.definer).toBe(true);
  });
});

describe('withdraw from another of the requester\'s stores', () => {
  it('manager and shift manager at Sewell can withdraw a Mullica Hill request; store acted from is recorded', async () => {
    const id = await newReq('aidan', 'mh');
    await as('mgrSW');
    expect(await attempt(() => q('SELECT withdraw_availability_request($1, $2)', [id, L.sw]))).toBe('ok');
    const a = await audit(id);
    expect(a.at(-1)).toMatchObject({ action: 'withdrawn', by: P.mgrSW, loc: L.sw });
    const id2 = await newReq('aidan', 'mh');
    await as('shiftSW');
    expect(await attempt(() => q('SELECT withdraw_availability_request($1)', [id2]))).toBe('ok');
  });
  it('team member at Sewell and a manager in another org are refused', async () => {
    const id = await newReq('aidan', 'mh');
    await as('crewSW');
    expect(await attempt(() => q('SELECT withdraw_availability_request($1)', [id]))).toMatch(/permission/);
    await as('mgrOther');
    expect(await attempt(() => q('SELECT withdraw_availability_request($1)', [id]))).toMatch(/permission/);
  });
  it('a store the caller cannot access is not recorded (falls back to the submitted store)', async () => {
    const id = await newReq('aidan', 'mh');
    await as('mgrSW');
    await q('SELECT withdraw_availability_request($1, $2)', [id, L.other]);
    expect((await audit(id)).at(-1)).toMatchObject({ action: 'withdrawn', loc: L.mh });
  });
  it('requester can still withdraw their own pending request', async () => {
    const id = await newReq('aidan', 'sw');
    await as('aidan');
    expect(await attempt(() => q('SELECT withdraw_availability_request($1)', [id]))).toBe('ok');
  });
});

describe('decide_time_off_request', () => {
  it('records the store the manager approved from', async () => {
    const id = await newReq('aidan', 'mh');
    await as('mgrSW');
    expect(await attempt(() => q("SELECT decide_time_off_request($1, 'approved', $2)", [id, L.sw]))).toBe('ok');
    expect((await audit(id)).at(-1)).toMatchObject({ action: 'approved', by: P.mgrSW, loc: L.sw });
    await db.exec('RESET ROLE');
    expect((await q('SELECT status, reviewed_by FROM availability_requests WHERE id=$1', [id]))[0]).toEqual({ status: 'approved', reviewed_by: P.mgrSW });
  });
  it('deny saves the reason; bad status and other-org managers are refused', async () => {
    const id = await newReq('aidan', 'mh');
    await as('mgrSW');
    await q("SELECT decide_time_off_request($1, 'denied', $2, '  Short staffed ')", [id, L.sw]);
    await db.exec('RESET ROLE');
    expect((await q('SELECT denial_reason FROM availability_requests WHERE id=$1', [id]))[0].denial_reason).toBe('Short staffed');
    await as('mgrSW');
    expect(await attempt(() => q("SELECT decide_time_off_request($1, 'withdrawn', $2)", [id, L.sw]))).toMatch(/approved or denied/);
    const id2 = await newReq('aidan', 'mh');
    await as('mgrOther');
    expect(await attempt(() => q("SELECT decide_time_off_request($1, 'approved', $2)", [id2, L.other]))).toMatch(/cannot update/);
    await as(null, 'anon');
    expect(await attempt(() => q("SELECT decide_time_off_request($1, 'approved')", [id2]))).toMatch(/permission denied/);
  });
});

describe('time_off_request_store_info', () => {
  it('returns submitted store, decision store/name and same-org blackouts only', async () => {
    const id = await newReq('aidan', 'mh', '2026-12-24', '2026-12-26');
    await as('mgrSW');
    await q("SELECT decide_time_off_request($1, 'approved', $2)", [id, L.sw]);
    const [row] = await q<any>('SELECT * FROM time_off_request_store_info($1)', [[id]]);
    expect(row.submitted_location_name).toBe('Mullica Hill');
    expect(row.decided_action).toBe('approved');
    expect(row.decided_by_name).toBe('mgrSW Name');
    expect(row.decision_location_name).toBe('Sewell');
    expect(row.blackouts).toEqual([
      { location_id: L.mh, location_name: 'Mullica Hill', dates: ['2026-12-24'] },
      { location_id: L.sw, location_name: 'Sewell', dates: ['2026-12-25'] },
    ]); // Other Org Store also has 12-24 blacked out but is another org
  });
  it('is empty for people who cannot see the request', async () => {
    const id = await newReq('aidan', 'mh');
    for (const n of ['crewSW', 'mgrOther']) {
      await as(n);
      expect(await q('SELECT * FROM time_off_request_store_info($1)', [[id]])).toHaveLength(0);
    }
    for (const n of ['aidan', 'schedSW', 'mgrMH']) {
      await as(n);
      expect(await q('SELECT * FROM time_off_request_store_info($1)', [[id]])).toHaveLength(1);
    }
    await as(null, 'anon');
    expect(await attempt(() => q('SELECT * FROM time_off_request_store_info($1)', [[id]]))).toMatch(/permission denied/);
  });
});

describe('0163 undo', () => {
  it('restores the 1-arg withdraw and drops the new functions', async () => {
    await db.exec('RESET ROLE');
    await db.exec(undo0163);
    const sigs = (await q<{ s: string }>("SELECT oid::regprocedure::text AS s FROM pg_proc WHERE proname IN ('withdraw_availability_request','decide_time_off_request','time_off_request_store_info')")).map((r) => r.s);
    expect(sigs).toEqual(['withdraw_availability_request(uuid)']);
    await db.exec(m0163); // re-apply after undo works
  });
});
