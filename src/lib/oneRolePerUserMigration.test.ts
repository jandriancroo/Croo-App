// @vitest-environment node
// 0150 / 0151 / 0152 (one role per person, Dec 14, 2026) on a real Postgres (PGlite), plus their undo scripts.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const m0150 = read('drizzle/migrations/0150_role_rank_highest_role_readers.sql');
const m0151 = read('drizzle/migrations/0151_one_role_per_user_cleanup.sql');
const m0152 = read('drizzle/migrations/0152_one_role_per_user_enforce.sql');
const u0150 = read('SHARED_WORKSPACE/undo/0150_role_rank_highest_role_readers.down.sql');
const u0151 = read('SHARED_WORKSPACE/undo/0151_one_role_per_user_cleanup.down.sql');
const u0152 = read('SHARED_WORKSPACE/undo/0152_one_role_per_user_enforce.down.sql');

const A = 'a0000000-0000-0000-0000-000000000001'; // team_member + shift_manager (team_member row created first)
const B = 'b0000000-0000-0000-0000-000000000001'; // team_member + manager + admin (like Tinisha)
const C = 'c0000000-0000-0000-0000-000000000001'; // team_member only
const D = 'd0000000-0000-0000-0000-000000000001'; // team_member + org_admin
const E = 'e0000000-0000-0000-0000-000000000001'; // admin + team_member, no profile (like the orphan account)
const TASK = '70000000-0000-0000-0000-000000000001';

const ALL_ROLES = ['admin', 'manager', 'team_member', 'general_manager', 'shift_manager', 'super_admin', 'org_admin', 'brand_admin', 'fbc', 'shift_manager_in_training', 'scheduling_manager'];

// Live Dec 14 definitions (copied from the database) so 0150 / its undo are tested against the real "before".
const LIVE_BEFORE = `
CREATE FUNCTION public.get_user_role(_user_id uuid) RETURNS app_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT role FROM public.user_roles WHERE user_id = _user_id ORDER BY CASE role
    WHEN 'super_admin' THEN 0 WHEN 'brand_admin' THEN 1 WHEN 'org_admin' THEN 2 WHEN 'admin' THEN 3 WHEN 'manager' THEN 4
    WHEN 'general_manager' THEN 4 WHEN 'shift_manager' THEN 5 WHEN 'shift_manager_in_training' THEN 6 WHEN 'scheduling_manager' THEN 7
    WHEN 'team_member' THEN 8 END LIMIT 1 $f$;
CREATE FUNCTION public.punch_clock_get_role(_user_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT COALESCE((SELECT ur.role::text FROM public.user_roles ur WHERE ur.user_id = _user_id LIMIT 1), 'team_member'); $f$;
CREATE FUNCTION public.is_task_assignee(_task_id uuid, _user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (SELECT 1 FROM public.temporary_task_assignments ta WHERE ta.task_id = _task_id
    AND (ta.user_id = _user_id OR ta.role = (SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = _user_id LIMIT 1))) $f$;
CREATE FUNCTION public.handle_new_user_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF COALESCE((NEW.raw_user_meta_data->>'is_punch_device')::boolean, false) THEN RETURN NEW; END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'team_member'::app_role);
  RETURN NEW;
END; $f$;
`;

async function setup() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}');
    CREATE TYPE public.app_role AS ENUM (${ALL_ROLES.map((r) => `'${r}'`).join(',')});
    CREATE TABLE public.user_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role app_role NOT NULL DEFAULT 'team_member',
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE (user_id, role));
    CREATE TABLE public.temporary_task_assignments(task_id uuid, user_id uuid, role app_role);
    ${LIVE_BEFORE}
    CREATE TRIGGER on_auth_user_created_role AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_role();
    -- team_member rows are inserted FIRST (like the signup trigger), so "first row" = team_member on PGlite.
    INSERT INTO public.user_roles(user_id, role, created_at) VALUES
      ('${A}','team_member', now() - interval '2 days'), ('${A}','shift_manager', now() - interval '1 day'),
      ('${B}','team_member', now() - interval '3 days'), ('${B}','manager', now() - interval '2 days'), ('${B}','admin', now() - interval '1 day'),
      ('${C}','team_member', now()),
      ('${D}','team_member', now() - interval '2 days'), ('${D}','org_admin', now() - interval '1 day'),
      ('${E}','team_member', now() - interval '2 days'), ('${E}','admin', now() - interval '1 day');
    INSERT INTO public.temporary_task_assignments VALUES ('${TASK}', NULL, 'shift_manager');`);
  return db;
}
const rows = async (db: PGlite, sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
const one = async (db: PGlite, sql: string, p: unknown[] = []) => (await rows(db, sql, p))[0];
const roleMap = async (db: PGlite) => Object.fromEntries((await rows(db, "SELECT user_id::text u, string_agg(role::text, '+' ORDER BY role::text) r FROM user_roles GROUP BY 1")).map((x) => [x.u, x.r]));
const snapshot = (db: PGlite) => rows(db, 'SELECT id, user_id, role::text, created_at, updated_at FROM user_roles ORDER BY id');

describe('0150 highest-role readers', () => {
  it('before 0150 the punch clock and task checks read the FIRST row (the bug)', async () => {
    const db = await setup();
    expect((await one(db, 'SELECT punch_clock_get_role($1) r', [A])).r).toBe('team_member');
    expect((await one(db, 'SELECT is_task_assignee($1,$2) v', [TASK, A])).v).toBe(false);
  });
  it('after 0150: punch_clock_get_role / is_task_assignee / get_user_role = highest role; no role -> team_member', async () => {
    const db = await setup();
    await db.exec(m0150);
    for (const [u, r] of [[A, 'shift_manager'], [B, 'admin'], [C, 'team_member'], [D, 'org_admin'], [E, 'admin']]) {
      expect((await one(db, 'SELECT punch_clock_get_role($1) r', [u])).r).toBe(r);
      expect((await one(db, 'SELECT get_user_role($1)::text r', [u])).r).toBe(r);
    }
    expect((await one(db, 'SELECT punch_clock_get_role($1) r', ['f0000000-0000-0000-0000-000000000009'])).r).toBe('team_member');
    expect((await one(db, 'SELECT is_task_assignee($1,$2) v', [TASK, A])).v).toBe(true);
    expect((await one(db, 'SELECT is_task_assignee($1,$2) v', [TASK, C])).v).toBe(false);
  });
  it('get_user_role gives the same answer as before for every pair of roles (only fbc moves up from last)', async () => {
    const db = await setup();
    const before: Record<string, string> = {};
    const pairs: [string, string][] = [];
    for (const x of ALL_ROLES) for (const y of ALL_ROLES) if (x < y && !(['manager', 'general_manager'].includes(x) && ['manager', 'general_manager'].includes(y))) pairs.push([x, y]);
    const uid = (i: number) => `99999999-0000-0000-0000-${String(i).padStart(12, '0')}`;
    for (let i = 0; i < pairs.length; i++) await db.query('INSERT INTO user_roles(user_id, role) VALUES ($1,$2),($1,$3)', [uid(i), pairs[i][0], pairs[i][1]]);
    for (let i = 0; i < pairs.length; i++) before[i] = (await one(db, 'SELECT get_user_role($1)::text r', [uid(i)])).r;
    await db.exec(m0150);
    for (let i = 0; i < pairs.length; i++) {
      const after = (await one(db, 'SELECT get_user_role($1)::text r', [uid(i)])).r;
      if (pairs[i].includes('fbc')) continue;
      expect([pairs[i], after]).toEqual([pairs[i], before[i]]);
    }
    expect((await one(db, 'SELECT app_role_rank(\'fbc\') < app_role_rank(\'org_admin\') AND app_role_rank(\'fbc\') > app_role_rank(\'brand_admin\') ok')).ok).toBe(true);
  });
  it('is idempotent and its undo restores the first-row behavior and drops app_role_rank', async () => {
    const db = await setup();
    await db.exec(m0150); await db.exec(m0150);
    await db.exec(u0150);
    expect((await one(db, 'SELECT punch_clock_get_role($1) r', [A])).r).toBe('team_member');
    expect((await one(db, "SELECT count(*)::int n FROM pg_proc WHERE proname='app_role_rank'")).n).toBe(0);
  });
});

describe('0151 cleanup', () => {
  it('keeps each person\'s highest role, deletes the rest, backs up every row of multi-role people (same ids)', async () => {
    const db = await setup();
    const before = await snapshot(db);
    await db.exec(m0150); await db.exec(m0151);
    expect(await roleMap(db)).toEqual({ [A]: 'shift_manager', [B]: 'admin', [C]: 'team_member', [D]: 'org_admin', [E]: 'admin' });
    const backup = await rows(db, 'SELECT id, user_id, role::text, created_at, updated_at FROM user_roles_backup_20261214 ORDER BY id');
    expect(backup).toEqual(before.filter((r) => r.user_id !== C));
    // kept rows are the original rows (same id), not re-inserted ones
    const kept = await snapshot(db);
    for (const k of kept) expect(before).toContainEqual(k);
  });
  it('safe to run twice: nothing more deleted or backed up', async () => {
    const db = await setup();
    await db.exec(m0150); await db.exec(m0151);
    const s1 = await snapshot(db);
    await db.exec(m0151);
    expect(await snapshot(db)).toEqual(s1);
    expect((await one(db, 'SELECT count(*)::int n FROM user_roles_backup_20261214')).n).toBe(9);
  });
  it('backup table is closed to app users', async () => {
    const db = await setup();
    await db.exec(m0150); await db.exec(m0151);
    await db.exec('SET ROLE authenticated');
    await expect(db.query('SELECT * FROM user_roles_backup_20261214')).rejects.toThrow(/permission denied/);
    await db.exec('RESET ROLE');
  });
  it('undo puts every deleted row back exactly', async () => {
    const db = await setup();
    const before = await snapshot(db);
    await db.exec(m0150); await db.exec(m0151);
    await db.exec(u0151); await db.exec(u0151);
    expect(await snapshot(db)).toEqual(before);
  });
});

describe('0152 enforce one role per person', () => {
  it('refuses (clear message) if the cleanup has not run, and changes nothing', async () => {
    const db = await setup();
    await db.exec(m0150);
    await expect(db.exec(m0152)).rejects.toThrow(/still have more than one role row/);
    expect((await one(db, "SELECT count(*)::int n FROM pg_indexes WHERE indexname='user_roles_one_role_per_user'")).n).toBe(0);
  });
  it('after the cleanup: unique index blocks a 2nd role row; update in place still works', async () => {
    const db = await setup();
    await db.exec(m0150); await db.exec(m0151); await db.exec(m0152); await db.exec(m0152);
    await expect(db.query("INSERT INTO user_roles(user_id, role) VALUES ($1,'manager')", [C])).rejects.toThrow(/user_roles_one_role_per_user/);
    await db.query("UPDATE user_roles SET role='manager' WHERE user_id=$1", [C]);
    expect((await roleMap(db))[C]).toBe('manager');
  });
  it('signup trigger: one row; invite_role from app_metadata only, allowlisted; devices get none', async () => {
    const db = await setup();
    await db.exec(m0150); await db.exec(m0151); await db.exec(m0152);
    const ids = ['10000000-0000-0000-0000-00000000000' + 1, '10000000-0000-0000-0000-00000000000' + 2, '10000000-0000-0000-0000-00000000000' + 3, '10000000-0000-0000-0000-00000000000' + 4, '10000000-0000-0000-0000-00000000000' + 5];
    await db.query("INSERT INTO auth.users(id) VALUES ($1)", [ids[0]]);
    await db.query("INSERT INTO auth.users(id, raw_app_meta_data) VALUES ($1, '{\"invite_role\":\"manager\"}')", [ids[1]]);
    await db.query("INSERT INTO auth.users(id, raw_app_meta_data) VALUES ($1, '{\"invite_role\":\"super_admin\"}')", [ids[2]]);
    await db.query("INSERT INTO auth.users(id, raw_user_meta_data) VALUES ($1, '{\"invite_role\":\"admin\"}')", [ids[3]]); // user-editable metadata is ignored
    await db.query("INSERT INTO auth.users(id, raw_user_meta_data) VALUES ($1, '{\"is_punch_device\":true}')", [ids[4]]);
    const m = await roleMap(db);
    expect([m[ids[0]], m[ids[1]], m[ids[2]], m[ids[3]], m[ids[4]]]).toEqual(['team_member', 'manager', 'team_member', 'team_member', undefined]);
    // user-service then calls setUserRole: the row already matches -> nothing else to write; old-style upsert of the same role is a no-op
    await db.query("INSERT INTO user_roles(user_id, role) VALUES ($1,'manager') ON CONFLICT (user_id, role) DO NOTHING", [ids[1]]);
    expect((await one(db, 'SELECT count(*)::int n FROM user_roles WHERE user_id=$1', [ids[1]])).n).toBe(1);
  });
  it('full undo chain (0152 -> 0151 -> 0150) restores the original rows, trigger and readers', async () => {
    const db = await setup();
    const before = await snapshot(db);
    await db.exec(m0150); await db.exec(m0151); await db.exec(m0152);
    await db.exec(u0152); await db.exec(u0151); await db.exec(u0150);
    expect(await snapshot(db)).toEqual(before);
    expect((await one(db, "SELECT count(*)::int n FROM pg_indexes WHERE indexname='user_roles_one_role_per_user'")).n).toBe(0);
    await db.query("INSERT INTO auth.users(id, raw_app_meta_data) VALUES ('20000000-0000-0000-0000-000000000001', '{\"invite_role\":\"manager\"}')");
    expect((await roleMap(db))['20000000-0000-0000-0000-000000000001']).toBe('team_member');
    // old first-row reader is back (which row is "first" after a restore is up to Postgres, so check the code)
    expect((await one(db, "SELECT prosrc FROM pg_proc WHERE proname='punch_clock_get_role'")).prosrc).toMatch(/LIMIT 1\), 'team_member'/);
  });
});
