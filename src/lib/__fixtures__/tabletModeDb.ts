// Shared PGlite setup for the Tablet mode migration tests (0147 + 0148). Test-only.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

export const sql0147 = readFileSync('drizzle/migrations/0147_tablet_mode_toggle.sql', 'utf8');
export const undo0147 = readFileSync('SHARED_WORKSPACE/undo/0147_tablet_mode_toggle.down.sql', 'utf8');
export const sql0148 = readFileSync('drizzle/migrations/0148_tablet_mode_sessions.sql', 'utf8');
export const undo0148 = readFileSync('SHARED_WORKSPACE/undo/0148_tablet_mode_sessions.down.sql', 'utf8');

export const ORG = '00000000-0000-0000-0000-0000000000a1';
export const STORE = '10000000-0000-0000-0000-000000000001';
export const OTHER = '10000000-0000-0000-0000-000000000002';
export const DEV = '50000000-0000-0000-0000-000000000001';       // live device at STORE
export const DEV_OLD = '50000000-0000-0000-0000-000000000002';   // revoked device at STORE
export const DEV_OTHER = '50000000-0000-0000-0000-000000000003'; // live device at OTHER
export const TABLET_USER = '20000000-0000-0000-0000-000000000001';
export const OWNER = '30000000-0000-0000-0000-000000000001';         // organization_members admin
export const ORGADMIN_ROLE = '30000000-0000-0000-0000-000000000002'; // user_roles org_admin + store access
export const STORE_ADMIN = '30000000-0000-0000-0000-000000000003';   // user_roles admin (NOT org admin)
export const MANAGER = '30000000-0000-0000-0000-000000000004';
export const ANA = '40000000-0000-0000-0000-000000000001'; // team member at STORE, clocked in at STORE, code 1111
export const BO = '40000000-0000-0000-0000-000000000002';  // team member at STORE, clocked out, 2222
export const CY = '40000000-0000-0000-0000-000000000003';  // OTHER only, clocked in at OTHER, 3333
export const DEE = '40000000-0000-0000-0000-000000000004'; // admin role at STORE, clocked in, 4444
export const EVE = '40000000-0000-0000-0000-000000000005'; // team member at STORE, clocked in at OTHER, 5555
export const FAY = '40000000-0000-0000-0000-000000000006'; // shift manager at STORE, on break, 6666

export async function setup(migrations: string[] = [sql0147, sql0148]) {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon, service_role;
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid, not_after timestamptz);
    CREATE TABLE auth.refresh_tokens(id serial PRIMARY KEY, session_id uuid REFERENCES auth.sessions(id) ON DELETE CASCADE);
    CREATE TABLE locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE organization_members(user_id uuid, organization_id uuid, org_role text);
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text, employee_pin text UNIQUE, is_active boolean);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE punch_clock_devices(id uuid PRIMARY KEY, auth_user_id uuid, location_id uuid, revoked_at timestamptz);
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, location_id uuid, punch_type text, punch_time timestamptz);
    CREATE TABLE punch_pin_lockouts(scope text, scope_id uuid, miss_count int);
    CREATE TABLE location_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid UNIQUE REFERENCES locations(id),
      birthday_events_enabled boolean DEFAULT true, punch_clock_background_url text, updated_at timestamptz DEFAULT now());
    ALTER TABLE location_settings ENABLE ROW LEVEL SECURITY;
    -- Stand-in for the live "Admins can manage location settings" policy: RLS lets admins write.
    CREATE POLICY ls_all ON location_settings FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = auth.uid() AND r.role IN ('admin','org_admin','super_admin')))
      WITH CHECK (EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = auth.uid() AND r.role IN ('admin','org_admin','super_admin')));
    CREATE POLICY ls_read ON location_settings FOR SELECT TO authenticated USING (true);
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    GRANT SELECT ON user_roles TO authenticated;
    GRANT SELECT, INSERT, UPDATE ON location_settings TO authenticated;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA auth TO service_role;
    CREATE FUNCTION is_super_admin(_u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=_u AND role='super_admin') $$;
    CREATE FUNCTION is_org_admin(_u uuid, _o uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM organization_members WHERE user_id=_u AND organization_id=_o AND org_role='admin') $$;
    CREATE FUNCTION has_role_or_higher(_u uuid, _r text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=_u AND role = ANY (CASE _r WHEN 'org_admin' THEN ARRAY['org_admin','fbc','brand_admin','super_admin'] ELSE ARRAY[_r] END)) $$;
    CREATE FUNCTION has_location_access(_u uuid, _l uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_locations WHERE user_id=_u AND location_id=_l) $$;
    INSERT INTO locations VALUES ('${STORE}','${ORG}'),('${OTHER}','${ORG}');
    INSERT INTO organization_members VALUES ('${OWNER}','${ORG}','admin');
    INSERT INTO user_roles VALUES ('${ORGADMIN_ROLE}','org_admin'),('${STORE_ADMIN}','admin'),('${MANAGER}','manager'),
      ('${ANA}','team_member'),('${BO}','team_member'),('${CY}','team_member'),('${DEE}','admin'),('${EVE}','team_member'),('${FAY}','shift_manager');
    INSERT INTO profiles VALUES ('${ANA}','Ana','1111',true),('${BO}','Bo','2222',true),('${CY}','Cy','3333',true),
      ('${DEE}','Dee','4444',true),('${EVE}','Eve','5555',true),('${FAY}','Fay','6666',true);
    INSERT INTO user_locations VALUES ('${ANA}','${STORE}'),('${BO}','${STORE}'),('${CY}','${OTHER}'),('${DEE}','${STORE}'),
      ('${EVE}','${STORE}'),('${FAY}','${STORE}'),('${ORGADMIN_ROLE}','${STORE}'),('${STORE_ADMIN}','${STORE}'),('${MANAGER}','${STORE}');
    INSERT INTO punch_clock_devices VALUES ('${DEV}','${TABLET_USER}','${STORE}',NULL),('${DEV_OLD}',gen_random_uuid(),'${STORE}',now()),
      ('${DEV_OTHER}',gen_random_uuid(),'${OTHER}',NULL);
    INSERT INTO time_punches(user_id, location_id, punch_type, punch_time) VALUES
      ('${ANA}','${STORE}','clock_in', now() - interval '2 hours'),
      ('${BO}','${STORE}','clock_in', now() - interval '6 hours'),('${BO}','${STORE}','clock_out', now() - interval '1 hour'),
      ('${CY}','${OTHER}','clock_in', now() - interval '1 hour'),
      ('${DEE}','${STORE}','clock_in', now() - interval '1 hour'),
      ('${EVE}','${OTHER}','clock_in', now() - interval '1 hour'),
      ('${FAY}','${STORE}','clock_in', now() - interval '3 hours'),('${FAY}','${STORE}','break_start', now() - interval '5 minutes');
    INSERT INTO location_settings(location_id) VALUES ('${STORE}');`);
  for (const m of migrations) await db.exec(m);
  return db;
}
export const as = (db: PGlite, uid: string, role = 'authenticated') => db.exec(`RESET ROLE; SET test.uid = '${uid}'; SET ROLE ${role}`);
export const svc = (db: PGlite) => db.exec('RESET ROLE; RESET test.uid; SET ROLE service_role');
export const on = async (db: PGlite, loc = STORE) => {
  await db.exec('RESET ROLE; RESET test.uid');
  await db.query('UPDATE location_settings SET tablet_mode_enabled = true WHERE location_id = $1', [loc]);
  await db.query('INSERT INTO location_settings(location_id, tablet_mode_enabled) VALUES ($1, true) ON CONFLICT (location_id) DO NOTHING', [loc]);
};
export const check = async (db: PGlite, dev: string, code: string | null) => {
  await svc(db);
  const r = await db.query<any>('SELECT public.tablet_session_check_code($1, $2) AS r', [dev, code]);
  return r.rows[0].r;
};
export const one = async (db: PGlite, q: string, p: unknown[] = []) => (await db.query<any>(q, p)).rows[0];

