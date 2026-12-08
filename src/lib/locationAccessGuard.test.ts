// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
const db = new PGlite();
const sql = readFileSync('drizzle/migrations/0130_guard_all_locations_enabled.sql', 'utf8');
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TYPE public.app_role AS ENUM ('team_member','shift_manager_in_training','shift_manager','scheduling_manager','manager','admin','org_admin','brand_admin','super_admin');
    CREATE TABLE public.profiles(id int PRIMARY KEY, all_locations_enabled boolean, marker text);
    CREATE TABLE public.user_roles(user_id uuid, role app_role);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
    CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND (role=_role OR role='super_admin' OR (role='org_admin' AND _role IN ('admin','manager','shift_manager','shift_manager_in_training')) OR (role='admin' AND _role IN ('manager','shift_manager','shift_manager_in_training')) OR (role='shift_manager' AND _role='shift_manager_in_training') OR (role='shift_manager_in_training' AND _role='shift_manager'))) $$;
    CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=_user_id AND role='super_admin') $$;
    GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
    GRANT SELECT,UPDATE ON profiles TO anon,authenticated,service_role;
    INSERT INTO profiles VALUES(1,false,'unchanged');`);
  await db.exec(sql);
}, 30000);
afterAll(() => db.close());
async function attempt(role: string | null, authRole: string, changed: boolean) {
  await db.exec('BEGIN');
  try {
    await db.exec('DELETE FROM user_roles');
    if (role) await db.query(`INSERT INTO user_roles VALUES('00000000-0000-0000-0000-000000000001',$1::app_role)`, [role]);
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)`, [role ? '00000000-0000-0000-0000-000000000001' : '', authRole]);
    await db.exec(`SET LOCAL ROLE ${authRole || 'service_role'}`);
    await db.exec(`UPDATE profiles SET all_locations_enabled=${changed ? 'true' : 'false'} WHERE id=1`);
    return 'allowed';
  } catch (error: any) { return error.code; }
  finally { await db.exec('ROLLBACK'); }
}
it.each(['team_member','shift_manager_in_training','shift_manager','scheduling_manager','manager','brand_admin'])('%s cannot change the mirror', async role => { expect(await attempt(role,'authenticated',true)).toBe('42501'); });
it.each(['admin','org_admin','super_admin'])('%s can change the mirror', async role => { expect(await attempt(role,'authenticated',true)).toBe('allowed'); });
it.each(['anon','authenticated'])('null UID %s cannot change the mirror', async role => { expect(await attempt(null,role,true)).toBe('42501'); });
it('trusted service with null UID can change the mirror', async () => { expect(await attempt(null,'service_role',true)).toBe('allowed'); });
it('unchanged flags bypass the gate, so ordinary profile saves continue', async () => { expect(await attempt('team_member','authenticated',false)).toBe('allowed'); });
it('every guard attempt rolls back all fixture data', async () => { expect((await db.query('SELECT * FROM profiles')).rows).toEqual([{ id: 1, all_locations_enabled: false, marker: 'unchanged' }]); });
it('guard is invoker, scoped to named column, and has no anon execute grant', async () => {
  const functionRow = (await db.query(`SELECT prosecdef,proconfig,has_function_privilege('anon','public.guard_all_locations_enabled()','EXECUTE') AS anon FROM pg_proc WHERE oid='public.guard_all_locations_enabled()'::regprocedure`)).rows[0];
  expect(functionRow).toEqual({ prosecdef: false, proconfig: ['search_path=public, pg_temp'], anon: false });
  const trigger = (await db.query(`SELECT pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE tgname='guard_all_locations_enabled'`)).rows[0] as any;
  expect(trigger.definition).toContain('BEFORE UPDATE OF all_locations_enabled');
});
