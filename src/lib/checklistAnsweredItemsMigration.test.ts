// @vitest-environment node
// get_checklist_answered_items: one row per checklist with distinct answered item ids
// inside that checklist's own window, at that store. Allowed only for callers with the
// store in their own list, or a live punch device paired to exactly that store.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229051500_checklist_answered_items.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/checklist_answered_items.down.sql', 'utf8');

const STORE_A = '10000000-0000-0000-0000-000000000001';
const STORE_B = '10000000-0000-0000-0000-000000000002';
const DAILY = '30000000-0000-0000-0000-000000000001';
const MONTHLY = '30000000-0000-0000-0000-000000000002';
const MANAGER_A = '00000000-0000-0000-0000-000000000001';
const MANAGER_B = '00000000-0000-0000-0000-000000000002';
const IPAD_A = '00000000-0000-0000-0000-000000000003';
const IPAD_REVOKED = '00000000-0000-0000-0000-000000000004';
const NOBODY = '00000000-0000-0000-0000-000000000005';
const item = (n: number) => `40000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE public.user_locations(user_id uuid, location_id uuid);
    CREATE TABLE public.punch_clock_devices(auth_user_id uuid, location_id uuid, revoked_at timestamptz);
    CREATE TABLE public.checklist_submissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), checklist_id uuid, location_id uuid);
    CREATE TABLE public.checklist_responses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), submission_id uuid, item_id uuid NOT NULL, created_at timestamptz, response_text text);
    -- Live read policies: devices can't read answers at all (the bug this function works around).
    ALTER TABLE public.checklist_submissions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.checklist_responses ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION public.my_location_ids() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT COALESCE(array_agg(location_id), '{}'::uuid[]) FROM public.user_locations WHERE user_id = auth.uid() $$;
    CREATE FUNCTION public.is_punch_device(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL) $$;
    CREATE FUNCTION public.punch_device_location(_user_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT location_id FROM public.punch_clock_devices WHERE auth_user_id = _user_id AND revoked_at IS NULL LIMIT 1 $$;
    GRANT SELECT ON public.checklist_submissions, public.checklist_responses TO authenticated;
    INSERT INTO public.user_locations VALUES ('${MANAGER_A}','${STORE_A}'), ('${MANAGER_B}','${STORE_B}');
    INSERT INTO public.punch_clock_devices VALUES ('${IPAD_A}','${STORE_A}',NULL), ('${IPAD_REVOKED}','${STORE_A}',now());`);
  // Store A: daily list answered today (items 1,2 + a duplicate of 1) and yesterday (item 3, outside window).
  // Monthly list: 1,500 answers across the month on items 10..14, plus one from last month (item 15).
  // Store B: daily list answered (item 9) — must never leak into store A.
  await db.exec(`
    INSERT INTO public.checklist_submissions(id, checklist_id, location_id) VALUES
      ('50000000-0000-0000-0000-000000000001','${DAILY}','${STORE_A}'),
      ('50000000-0000-0000-0000-000000000002','${MONTHLY}','${STORE_A}'),
      ('50000000-0000-0000-0000-000000000003','${DAILY}','${STORE_B}');
    INSERT INTO public.checklist_responses(submission_id, item_id, created_at, response_text) VALUES
      ('50000000-0000-0000-0000-000000000001','${item(1)}','2026-12-28 15:00+00','secret note'),
      ('50000000-0000-0000-0000-000000000001','${item(1)}','2026-12-28 16:00+00',NULL),
      ('50000000-0000-0000-0000-000000000001','${item(2)}','2026-12-29 07:59:59.999+00',NULL),
      ('50000000-0000-0000-0000-000000000001','${item(3)}','2026-12-27 20:00+00',NULL),
      ('50000000-0000-0000-0000-000000000002','${item(15)}','2026-11-30 20:00+00',NULL),
      ('50000000-0000-0000-0000-000000000003','${item(9)}','2026-12-28 15:00+00',NULL);
    INSERT INTO public.checklist_responses(submission_id, item_id, created_at)
      SELECT '50000000-0000-0000-0000-000000000002', ('40000000-0000-0000-0000-' || lpad((10 + g % 5)::text, 12, '0'))::uuid,
             '2026-12-01 09:00+00'::timestamptz + (g || ' minutes')::interval
      FROM generate_series(1, 1500) g;`);
  await db.exec(migration);
}, 30000);
afterAll(() => db.close());

const windows = [
  { checklist_id: DAILY, start_at: '2026-12-28T08:00:00.000Z', end_at: '2026-12-29T07:59:59.999Z' },
  { checklist_id: MONTHLY, start_at: '2026-12-01T08:00:00.000Z', end_at: '2027-01-01T07:59:59.999Z' },
];
const expectedA = { [DAILY]: [item(1), item(2)].sort(), [MONTHLY]: [10, 11, 12, 13, 14].map(item).sort() };

async function call(uid: string | null, store: string, w: unknown = windows) {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await db.exec('SET LOCAL ROLE authenticated');
    const rows = (await db.query<{ checklist_id: string; item_ids: string[] }>(
      `SELECT checklist_id, item_ids FROM public.get_checklist_answered_items($1, $2::jsonb) ORDER BY checklist_id`, [store, JSON.stringify(w)])).rows;
    return Object.fromEntries(rows.map(r => [r.checklist_id, [...r.item_ids].sort()]));
  } finally {
    await db.exec('ROLLBACK');
  }
}

it('counts distinct items inside each list window, including both edges', async () => {
  expect(await call(MANAGER_A, STORE_A)).toEqual(expectedA);
});

it('is not cut short by many answers: 1,500 monthly answers collapse to one row', async () => {
  expect(Object.keys(await call(MANAGER_A, STORE_A))).toHaveLength(2);
});

it('a punch device sees its own store only, and a revoked device sees nothing', async () => {
  expect(await call(IPAD_A, STORE_A)).toEqual(expectedA);
  expect(await call(IPAD_A, STORE_B)).toEqual({});
  expect(await call(IPAD_REVOKED, STORE_A)).toEqual({});
});

it('never mixes stores; users without the store and signed-out callers get nothing', async () => {
  expect(await call(MANAGER_A, STORE_B)).toEqual({});
  expect(await call(MANAGER_B, STORE_B)).toEqual({ [DAILY]: [item(9)] });
  expect(await call(NOBODY, STORE_A)).toEqual({});
  expect(await call(null, STORE_A)).toEqual({});
});

it('device still cannot read answers directly, so only item ids are exposed', async () => {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [IPAD_A]);
    await db.exec('SET LOCAL ROLE authenticated');
    expect((await db.query('SELECT * FROM public.checklist_responses')).rows).toHaveLength(0);
  } finally {
    await db.exec('ROLLBACK');
  }
  const cols = (await db.query<{ name: string }>(`SELECT unnest(proargnames) AS name FROM pg_proc WHERE proname = 'get_checklist_answered_items'`)).rows.map(r => r.name);
  expect(cols).toEqual(['_location_id', '_windows', 'checklist_id', 'item_ids']);
});

it('lists with no answers or an empty window list return nothing', async () => {
  expect(await call(MANAGER_A, STORE_A, [])).toEqual({});
  expect(await call(MANAGER_A, STORE_A, [{ checklist_id: '30000000-0000-0000-0000-000000000099', start_at: windows[0].start_at, end_at: windows[0].end_at }])).toEqual({});
});

it('has no anon execute, and undo removes it', async () => {
  const fn = (await db.query<any>(`SELECT prosecdef, has_function_privilege('anon', oid, 'EXECUTE') AS anon FROM pg_proc WHERE proname = 'get_checklist_answered_items'`)).rows[0];
  expect(fn).toEqual({ prosecdef: true, anon: false });
  await db.exec(undo);
  expect((await db.query(`SELECT 1 FROM pg_proc WHERE proname = 'get_checklist_answered_items'`)).rows).toHaveLength(0);
});
