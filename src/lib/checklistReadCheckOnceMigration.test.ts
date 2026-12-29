// @vitest-environment node
// Proves the check-once checklist read policies show every kind of user exactly the
// same rows as the old per-row has_location_access policies, and that undo restores them.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229044500_checklist_read_check_once.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/checklist_read_check_once.down.sql', 'utf8');

const U = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const L = (n: number) => `10000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const ORG_A = '20000000-0000-0000-0000-000000000001';
const ORG_B = '20000000-0000-0000-0000-000000000002';

const USERS: Record<string, string | null> = {
  super_admin: U(1),
  org_admin_a: U(2),
  crew_store1: U(3),
  multi_store1_store3: U(4),
  no_stores: U(5),
  punch_device_store2: U(6),
  org_member_not_admin: U(7),
  anon: null,
};

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE public.locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE public.user_locations(user_id uuid, location_id uuid);
    CREATE TABLE public.organization_members(user_id uuid, organization_id uuid, org_role text);
    CREATE TABLE public.user_roles(user_id uuid, role text);
    CREATE TABLE public.punch_clock_devices(auth_user_id uuid, location_id uuid, revoked_at timestamptz);
    CREATE TABLE public.checklist_submissions(id uuid PRIMARY KEY, location_id uuid REFERENCES public.locations(id));
    CREATE TABLE public.checklist_responses(id uuid PRIMARY KEY, submission_id uuid NOT NULL REFERENCES public.checklist_submissions(id), created_at timestamptz DEFAULT now());
    CREATE INDEX idx_checklist_responses_submission ON public.checklist_responses (submission_id);
    CREATE INDEX idx_checklist_responses_submission_id ON public.checklist_responses (submission_id);
    CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
    CREATE FUNCTION public.has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT is_super_admin(_user_id)
        OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = _user_id AND location_id = _location_id)
        OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id = l.organization_id
                   WHERE l.id = _location_id AND om.user_id = _user_id AND om.org_role = 'admin') $$;
    CREATE FUNCTION public.is_punch_device(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL) $$;
    CREATE FUNCTION public.punch_device_location(_user_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT location_id FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL LIMIT 1 $$;
    ALTER TABLE public.checklist_submissions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.checklist_responses ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Punch device can read checklist_submissions at its location" ON public.checklist_submissions FOR SELECT TO authenticated
      USING ((SELECT is_punch_device(auth.uid())) AND location_id = (SELECT punch_device_location(auth.uid())));
    GRANT SELECT ON public.checklist_submissions, public.checklist_responses TO anon, authenticated;`);
  // The policies exactly as live on 12/28/2026 (same text as the undo file).
  await db.exec(undo.replace(/DROP FUNCTION[^;]*;/, ''));
  await db.exec(`
    INSERT INTO public.locations VALUES ('${L(1)}','${ORG_A}'), ('${L(2)}','${ORG_A}'), ('${L(3)}','${ORG_B}');
    INSERT INTO public.user_roles VALUES ('${U(1)}','super_admin'), ('${U(3)}','team_member');
    INSERT INTO public.organization_members VALUES ('${U(2)}','${ORG_A}','admin'), ('${U(7)}','${ORG_A}','member');
    INSERT INTO public.user_locations VALUES ('${U(3)}','${L(1)}'), ('${U(4)}','${L(1)}'), ('${U(4)}','${L(3)}');
    INSERT INTO public.punch_clock_devices VALUES ('${U(6)}','${L(2)}',NULL);
    INSERT INTO public.checklist_submissions SELECT gen_random_uuid(), l.id FROM public.locations l, generate_series(1,3);
    INSERT INTO public.checklist_responses (id, submission_id) SELECT gen_random_uuid(), s.id FROM public.checklist_submissions s, generate_series(1,4);`);
}, 30000);
afterAll(() => db.close());

async function visible(uid: string | null) {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await db.exec(`SET LOCAL ROLE ${uid ? 'authenticated' : 'anon'}`);
    const subs = (await db.query<{ id: string }>('SELECT id FROM public.checklist_submissions ORDER BY id')).rows.map(r => r.id);
    const resp = (await db.query<{ id: string }>('SELECT id FROM public.checklist_responses ORDER BY id')).rows.map(r => r.id);
    return { subs, resp };
  } finally {
    await db.exec('ROLLBACK');
  }
}

async function snapshot() {
  const out: Record<string, { subs: string[]; resp: string[] }> = {};
  for (const [name, uid] of Object.entries(USERS)) out[name] = await visible(uid);
  return out;
}

it('new policies show every user type exactly the same rows, and undo restores them', async () => {
  const before = await snapshot();
  // Sanity: the fixture covers allow and deny cases.
  expect(before.super_admin.subs).toHaveLength(9);
  expect(before.org_admin_a.subs).toHaveLength(6);
  expect(before.crew_store1.subs).toHaveLength(3);
  expect(before.multi_store1_store3.subs).toHaveLength(6);
  expect(before.no_stores.subs).toHaveLength(0);
  expect(before.org_member_not_admin.subs).toHaveLength(0);
  expect(before.anon.subs).toHaveLength(0);
  expect(before.punch_device_store2.subs).toHaveLength(3);
  expect(before.punch_device_store2.resp).toHaveLength(0);

  await db.exec(migration);
  expect(await snapshot()).toEqual(before);

  await db.exec(undo);
  expect(await snapshot()).toEqual(before);
  await db.exec(migration);
});

it('my_location_ids answers only for the caller and replaces the duplicate indexes', async () => {
  const fn = (await db.query<any>(`SELECT pronargs, prosecdef, provolatile FROM pg_proc WHERE proname = 'my_location_ids'`)).rows[0];
  expect(fn).toEqual({ pronargs: 0, prosecdef: true, provolatile: 's' });
  const idx = (await db.query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE tablename = 'checklist_responses' ORDER BY 1`)).rows.map(r => r.indexname);
  expect(idx).toContain('idx_checklist_responses_submission_created');
  expect(idx).not.toContain('idx_checklist_responses_submission');
  expect(idx).not.toContain('idx_checklist_responses_submission_id');
});
