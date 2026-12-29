// @vitest-environment node
// Quick Tasks undo: the person who completed it, or shift manager and up, with access to the
// item's own store, and only for today in that store's time zone. Returns true only on a real change.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, describe } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229170000_quick_task_undo.sql', 'utf8');
const undoFile = readFileSync('SHARED_WORKSPACE/undo/quick_task_undo.down.sql', 'utf8');

const CREW = '00000000-0000-0000-0000-000000000001';      // completed the items, store A
const CREW2 = '00000000-0000-0000-0000-000000000002';     // other crew, store A
const SHIFT = '00000000-0000-0000-0000-000000000003';     // shift manager, store A
const SHIFT_B = '00000000-0000-0000-0000-000000000004';   // shift manager, store B only
const CREW_B = '00000000-0000-0000-0000-000000000005';    // crew at store B who "completed" a store A item
const MGR = '00000000-0000-0000-0000-000000000006';       // manager, store A
const A = '10000000-0000-0000-0000-000000000001';          // America/Los_Angeles
const B = '10000000-0000-0000-0000-000000000002';

const EV = '20000000-0000-0000-0000-000000000001';
const EV_OLD = '20000000-0000-0000-0000-000000000002';
const TASK = '30000000-0000-0000-0000-000000000001';
const TASK_OLD = '30000000-0000-0000-0000-000000000002';
const TASK_WU = '30000000-0000-0000-0000-000000000003';
const CAT = '40000000-0000-0000-0000-000000000001';
const CAT_OLD = '40000000-0000-0000-0000-000000000002';

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE public.user_roles(user_id uuid, role text);
    CREATE TABLE public.user_locations(user_id uuid, location_id uuid);
    CREATE TABLE public.locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE public.organization_members(organization_id uuid, user_id uuid, org_role text);
    CREATE TABLE public.location_settings(location_id uuid, timezone text);
    CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
    CREATE FUNCTION public.has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
      SELECT is_super_admin(_user_id)
        OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = _user_id AND location_id = _location_id)
        OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id = l.organization_id
                   WHERE l.id = _location_id AND om.user_id = _user_id AND om.org_role = 'admin') $$;
    CREATE FUNCTION public.has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role::text = ANY(
        CASE _minimum_role
          WHEN 'shift_manager' THEN ARRAY['shift_manager_in_training', 'shift_manager', 'manager', 'general_manager', 'admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin']
          ELSE ARRAY[]::text[] END)) $$;
    CREATE TABLE public.schedule_events(id uuid PRIMARY KEY, location_id uuid);
    CREATE TABLE public.event_task_completions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid, completed_date date, completed_by uuid, completed_at timestamptz DEFAULT now(), UNIQUE(event_id, completed_date));
    CREATE TABLE public.temporary_tasks(id uuid PRIMARY KEY, location_id uuid, completed_at timestamptz, completed_by uuid, is_active boolean DEFAULT true,
      write_up_id uuid, schedule_id uuid, audit_id uuid, task_style text DEFAULT 'standard');
    CREATE TABLE public.catering_orders(id uuid PRIMARY KEY, location_id uuid, pickup_date date, status text, completed_at timestamptz, completed_by uuid);

    INSERT INTO public.locations VALUES ('${A}', NULL), ('${B}', NULL);
    -- Store A runs on UTC+14 so its "today" differs from UTC for part of the day; proves store-zone math.
    INSERT INTO public.location_settings VALUES ('${A}', 'Pacific/Kiritimati'), ('${B}', 'America/Los_Angeles');
    INSERT INTO public.user_roles VALUES ('${CREW}','team_member'), ('${CREW2}','team_member'), ('${SHIFT}','shift_manager'),
      ('${SHIFT_B}','shift_manager'), ('${CREW_B}','team_member'), ('${MGR}','manager');
    INSERT INTO public.user_locations VALUES ('${CREW}','${A}'), ('${CREW2}','${A}'), ('${SHIFT}','${A}'), ('${MGR}','${A}'),
      ('${SHIFT_B}','${B}'), ('${CREW_B}','${B}');
    INSERT INTO public.schedule_events VALUES ('${EV}', '${A}'), ('${EV_OLD}', '${A}');
  `);
  await db.exec(migration);
}, 30000);
afterAll(() => db.close());

async function reset() {
  await db.exec(`
    DELETE FROM public.event_task_completions; DELETE FROM public.temporary_tasks; DELETE FROM public.catering_orders;
    INSERT INTO public.event_task_completions(event_id, completed_date, completed_by) VALUES
      ('${EV}', (now() AT TIME ZONE 'Pacific/Kiritimati')::date, '${CREW}'),
      ('${EV_OLD}', (now() AT TIME ZONE 'Pacific/Kiritimati')::date - 1, '${CREW}');
    INSERT INTO public.temporary_tasks(id, location_id, completed_at, completed_by, is_active, write_up_id) VALUES
      ('${TASK}', '${A}', now(), '${CREW}', false, NULL),
      ('${TASK_OLD}', '${A}', now() - interval '2 days', '${CREW}', false, NULL),
      ('${TASK_WU}', '${A}', now(), '${CREW}', false, gen_random_uuid());
    INSERT INTO public.catering_orders(id, location_id, pickup_date, status, completed_at, completed_by) VALUES
      ('${CAT}', '${A}', (now() AT TIME ZONE 'Pacific/Kiritimati')::date, 'completed', now(), '${SHIFT}'),
      ('${CAT_OLD}', '${A}', (now() AT TIME ZONE 'Pacific/Kiritimati')::date - 1, 'completed', now() - interval '1 day', '${SHIFT}');
  `);
}

async function undo(uid: string | null, kind: string, id: string): Promise<boolean> {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await db.exec(uid ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
    const r = await db.query<{ ok: boolean }>(`SELECT public.undo_dash_quick_task($1, $2) AS ok`, [kind, id]);
    await db.exec('COMMIT');
    return r.rows[0].ok;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}
const one = async <T,>(sql: string) => (await db.query<T>(sql)).rows[0];

describe('event tasks', () => {
  it('the person who checked it can undo today', async () => {
    await reset();
    expect(await undo(CREW, 'event', EV)).toBe(true);
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM event_task_completions WHERE event_id='${EV}'`)).n).toBe(0);
  });
  it('a shift manager at the store can undo someone else\'s check', async () => {
    await reset();
    expect(await undo(SHIFT, 'event', EV)).toBe(true);
  });
  it('another crew member cannot undo someone else\'s check', async () => {
    await reset();
    expect(await undo(CREW2, 'event', EV)).toBe(false);
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM event_task_completions WHERE event_id='${EV}'`)).n).toBe(1);
  });
  it('the completer loses undo once they no longer have access to the store', async () => {
    await reset();
    await db.exec(`DELETE FROM user_locations WHERE user_id='${CREW}'`);
    try {
      expect(await undo(CREW, 'event', EV)).toBe(false);
      expect(await undo(CREW, 'task', TASK)).toBe(false);
    } finally {
      await db.exec(`INSERT INTO user_locations VALUES ('${CREW}','${A}')`);
    }
  });
  it('a shift manager from another store cannot undo', async () => {
    await reset();
    expect(await undo(SHIFT_B, 'event', EV)).toBe(false);
  });
  it('yesterday\'s check stays (store time zone)', async () => {
    await reset();
    expect(await undo(CREW, 'event', EV_OLD)).toBe(false);
    expect(await undo(MGR, 'event', EV_OLD)).toBe(false);
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM event_task_completions WHERE event_id='${EV_OLD}'`)).n).toBe(1);
  });
  it('a second undo returns false', async () => {
    await reset();
    expect(await undo(CREW, 'event', EV)).toBe(true);
    expect(await undo(CREW, 'event', EV)).toBe(false);
  });
});

describe('regular quick tasks', () => {
  it('the completer can undo today and the task is active again', async () => {
    await reset();
    expect(await undo(CREW, 'task', TASK)).toBe(true);
    const row = await one<{ completed_at: unknown; completed_by: unknown; is_active: boolean }>(`SELECT completed_at, completed_by, is_active FROM temporary_tasks WHERE id='${TASK}'`);
    expect(row).toEqual({ completed_at: null, completed_by: null, is_active: true });
  });
  it('manager at the store can undo', async () => {
    await reset();
    expect(await undo(MGR, 'task', TASK)).toBe(true);
  });
  it('other crew cannot', async () => {
    await reset();
    expect(await undo(CREW2, 'task', TASK)).toBe(false);
  });
  it('completed on an earlier day stays done', async () => {
    await reset();
    expect(await undo(CREW, 'task', TASK_OLD)).toBe(false);
    expect(await undo(MGR, 'task', TASK_OLD)).toBe(false);
  });
  it('corrective action (write-up) tasks are never reopened', async () => {
    await reset();
    expect(await undo(CREW, 'task', TASK_WU)).toBe(false);
    expect(await undo(MGR, 'task', TASK_WU)).toBe(false);
  });
});

describe('catering orders', () => {
  it('the shift manager who completed it can undo; order goes back to pending', async () => {
    await reset();
    expect(await undo(SHIFT, 'catering', CAT)).toBe(true);
    const row = await one<{ status: string; completed_at: unknown; completed_by: unknown }>(`SELECT status, completed_at, completed_by FROM catering_orders WHERE id='${CAT}'`);
    expect(row).toEqual({ status: 'pending', completed_at: null, completed_by: null });
  });
  it('crew cannot undo a catering completion', async () => {
    await reset();
    expect(await undo(CREW, 'catering', CAT)).toBe(false);
  });
  it('an earlier pickup day stays completed', async () => {
    await reset();
    expect(await undo(SHIFT, 'catering', CAT_OLD)).toBe(false);
    expect(await undo(MGR, 'catering', CAT_OLD)).toBe(false);
  });
});

describe('access', () => {
  it('signed out is refused', async () => {
    await reset();
    await expect(undo(null, 'event', EV)).rejects.toThrow();
  });
  it('unknown kind returns false', async () => {
    await reset();
    expect(await undo(MGR, 'other', EV)).toBe(false);
  });
  it('the down file removes the function', async () => {
    await db.exec(undoFile);
    const r = await db.query<{ n: number }>(`SELECT count(*)::int n FROM pg_proc WHERE proname='undo_dash_quick_task'`);
    expect(r.rows[0].n).toBe(0);
    await db.exec(migration);
  });
});
