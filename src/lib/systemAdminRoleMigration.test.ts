// @vitest-environment node
// System Admin role: only the super admin grants it; system admins (and the super admin)
// can read the System Command Center and Store matrix; everyone else is refused by the
// database, not just hidden in the menu.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229070000_system_admin_role.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/system_admin_role.down.sql', 'utf8');

const JORDAN = '00000000-0000-0000-0000-000000000001'; // super admin
const JOHNNY = '00000000-0000-0000-0000-000000000002'; // org admin who becomes system admin
const CREW = '00000000-0000-0000-0000-000000000003';   // ordinary user
const STORE_A = '10000000-0000-0000-0000-000000000001';
const STORE_B = '10000000-0000-0000-0000-000000000002';

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA extensions;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE public.user_roles(user_id uuid, role text);
    CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
    CREATE TABLE public.kb_editors(user_id uuid, enabled boolean);
    CREATE TABLE public.kb_articles(id uuid DEFAULT gen_random_uuid(), status text);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY, full_name text, email text);
    CREATE TABLE public.brands(id uuid PRIMARY KEY, name text);
    CREATE TABLE public.organizations(id uuid PRIMARY KEY, name text, brand_id uuid);
    CREATE TABLE public.locations(id uuid PRIMARY KEY, name text, organization_id uuid, brand_id uuid, is_active boolean, is_test_location boolean, fresh_kds_active boolean);
    CREATE TABLE public.location_integrations(location_id uuid, integration_type text, is_active boolean);
    CREATE TABLE public.db_stall_minutes(minute_start timestamptz, max_connections int, max_active int, max_lock_waiters int, max_idle_in_tx int, max_stmt_secs numeric);
    CREATE TABLE public.support_tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_number int, user_id uuid, category text, description text, status text, is_system boolean, created_at timestamptz DEFAULT now());
    CREATE TABLE public.support_messages(id uuid DEFAULT gen_random_uuid(), ticket_id uuid, sender_id uuid, content text, created_at timestamptz);
    CREATE TABLE public.system_alerts(title text, status text, published_at timestamptz, scheduled_for timestamptz, created_at timestamptz DEFAULT now());
    INSERT INTO auth.users VALUES ('${JORDAN}'), ('${JOHNNY}'), ('${CREW}');
    INSERT INTO public.user_roles VALUES ('${JORDAN}','super_admin'), ('${JOHNNY}','org_admin'), ('${CREW}','team_member');
    INSERT INTO public.profiles VALUES ('${JORDAN}','Jordan','j@x.com'), ('${JOHNNY}','Johnny Tellez','johnny@x.com');
    INSERT INTO public.brands VALUES ('20000000-0000-0000-0000-000000000001','Blaze Pizza');
    INSERT INTO public.organizations VALUES ('30000000-0000-0000-0000-000000000001','Jo Pizza LLC','20000000-0000-0000-0000-000000000001');
    INSERT INTO public.locations VALUES
      ('${STORE_A}','Hemet','30000000-0000-0000-0000-000000000001',NULL,true,false,true),
      ('${STORE_B}','Anaheim','30000000-0000-0000-0000-000000000001',NULL,false,false,true);
    INSERT INTO public.location_integrations VALUES ('${STORE_A}','qubeyond',true), ('${STORE_A}','pfg',true), ('${STORE_B}','qubeyond',true);
    -- Recorder: rows every minute, with a 10-minute silence 2 hours ago.
    INSERT INTO public.db_stall_minutes(minute_start, max_connections, max_active, max_lock_waiters, max_idle_in_tx, max_stmt_secs)
      SELECT date_trunc('minute', now()) - (g || ' minutes')::interval, 40 + g % 7, g % 5, 0, 0, 0.2
      FROM generate_series(0, 300) g WHERE g NOT BETWEEN 111 AND 119;
    INSERT INTO public.support_tickets(id, ticket_number, user_id, category, description, status, is_system) VALUES
      ('40000000-0000-0000-0000-000000000001', 101, '${CREW}', 'bug', 'Clock froze', 'open', false),
      ('40000000-0000-0000-0000-000000000002', 102, NULL, 'other', 'Hemet — System Alert: task failed', 'open', true),
      ('40000000-0000-0000-0000-000000000003', 103, '${CREW}', 'bug', 'Old one', 'resolved', false);
    INSERT INTO public.support_messages(ticket_id, sender_id, content, created_at) VALUES
      ('40000000-0000-0000-0000-000000000001', '${CREW}', 'still broken', now());
    INSERT INTO public.kb_articles(status) VALUES ('draft'), ('draft');`);
  await db.exec(migration);
}, 30000);
afterAll(() => db.close());

async function as<T>(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await db.exec(uid ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
    const rows = (await db.query<T>(sql, params)).rows;
    await db.exec('COMMIT');
    return rows;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}
const refused = (p: Promise<unknown>) => expect(p).rejects.toThrow();

it('only the super admin can grant System Admin', async () => {
  await refused(as(JOHNNY, `INSERT INTO public.system_admins(user_id) VALUES ($1)`, [JOHNNY]));
  await refused(as(CREW, `INSERT INTO public.system_admins(user_id) VALUES ($1)`, [CREW]));
  await as(JORDAN, `INSERT INTO public.system_admins(user_id, granted_by) VALUES ($1, $2)`, [JOHNNY, JORDAN]);
  expect((await as<{ am_system_admin: boolean }>(JOHNNY, `SELECT public.am_system_admin()`))[0].am_system_admin).toBe(true);
  expect((await as<{ am_system_admin: boolean }>(JORDAN, `SELECT public.am_system_admin()`))[0].am_system_admin).toBe(true);
  expect((await as<{ am_system_admin: boolean }>(CREW, `SELECT public.am_system_admin()`))[0].am_system_admin).toBe(false);
});

it('a system admin sees only their own row and cannot remove anyone', async () => {
  expect(await as(JOHNNY, `SELECT user_id FROM public.system_admins`)).toEqual([{ user_id: JOHNNY }]);
  expect(await as(CREW, `SELECT user_id FROM public.system_admins`)).toEqual([]);
  await as(JOHNNY, `DELETE FROM public.system_admins WHERE user_id = $1`, [JOHNNY]);
  expect(await as(JORDAN, `SELECT user_id FROM public.system_admins`)).toEqual([{ user_id: JOHNNY }]);
  await refused(as(JOHNNY, `SELECT * FROM public.list_system_admins()`));
  expect((await as<{ full_name: string }>(JORDAN, `SELECT full_name FROM public.list_system_admins()`))[0].full_name).toBe('Johnny Tellez');
});

it('nobody can ask about someone else directly', async () => {
  await refused(as(CREW, `SELECT public.is_system_admin($1)`, [JORDAN]));
  await refused(as(null, `SELECT public.am_system_admin()`));
});

it('Store matrix: system admins yes, everyone else refused', async () => {
  const rows = await as<{ location_name: string; is_active: boolean; integrations: Record<string, boolean> }>(JOHNNY, `SELECT * FROM public.get_store_matrix()`);
  expect(rows.map((r) => r.location_name).sort()).toEqual(['Anaheim', 'Hemet']);
  const hemet = rows.find((r) => r.location_name === 'Hemet')!;
  expect(hemet.integrations).toEqual({ qubeyond: true, pfg: true });
  await refused(as(CREW, `SELECT * FROM public.get_store_matrix()`));
  await refused(as(null, `SELECT * FROM public.get_store_matrix()`));
});

it('overview: numbers, freeze gap, open tickets with who spoke last', async () => {
  const [{ o }] = await as<{ o: any }>(JOHNNY, `SELECT public.get_system_overview(4) AS o`);
  expect(o.hours).toBe(4);
  expect(o.series.length).toBeGreaterThan(40);
  expect(o.freeze_gaps.length).toBe(1);
  expect(o.freeze_gaps[0].seconds).toBe(540);
  expect(o.tickets_open).toBe(2);
  expect(o.tickets_open_people).toBe(1);
  const t101 = o.tickets.find((t: any) => t.ticket_number === 101);
  expect(t101.last_message).toBe('still broken');
  expect(t101.last_from_staff).toBe(false);
  expect(o.kb.drafts).toBe(2);
  expect(o.failed_jobs.count).toBeNull(); // no cron schema here: degrades, doesn't break
  const [{ o: big }] = await as<{ o: any }>(JORDAN, `SELECT public.get_system_overview(500) AS o`);
  expect(big.hours).toBe(48);
  await refused(as(CREW, `SELECT public.get_system_overview(24)`));
});

it('system admins can write Knowledge Base drafts', async () => {
  expect((await as<{ is_kb_editor: boolean }>(JOHNNY, `SELECT public.is_kb_editor()`))[0].is_kb_editor).toBe(true);
  expect((await as<{ is_kb_editor: boolean }>(CREW, `SELECT public.is_kb_editor()`))[0].is_kb_editor).toBe(false);
});

it('undo removes the role cleanly and is re-runnable', async () => {
  await db.exec(undo);
  await db.exec(undo);
  expect((await db.query(`SELECT to_regclass('public.system_admins') AS t`)).rows[0]).toEqual({ t: null });
  expect((await as<{ is_kb_editor: boolean }>(JOHNNY, `SELECT public.is_kb_editor()`))[0].is_kb_editor).toBe(false);
  await db.exec(migration);
});
