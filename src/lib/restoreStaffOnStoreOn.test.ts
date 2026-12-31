// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Rule (Jordan, 2026-12-26, Scheduling & Labor #12): turning a store back on restores only the people
// automatically deactivated when it was switched off. Previously inactive, deleted, and later manually
// deactivated people stay inactive. Applying the migration changes nobody.
const ORG = '00000000-0000-0000-0000-0000000000a1';
const L1 = '00000000-0000-0000-0000-0000000000b1';
const L2 = '00000000-0000-0000-0000-0000000000b2';
const L3 = '00000000-0000-0000-0000-0000000000b3';
const SUPER = '00000000-0000-0000-0000-000000000001';
const u = (n: number) => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, '0')}`;
const SOLO = u(1), TWO_BOTH_OFF = u(2), TWO_ONE_LIVE = u(3), ALREADY_OFF = u(8), DELETED = u(9), MANUAL_LATER = u(12);

async function setup(applyNew = true) {
  const db = new PGlite();
  await db.exec(`CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT NULLIF(current_setting('test.role', true), '') $$;
    CREATE FUNCTION is_super_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = '${SUPER}'::uuid $$;
    CREATE TABLE organizations(id uuid PRIMARY KEY, name text, is_active boolean NOT NULL DEFAULT true);
    CREATE TABLE locations(id uuid PRIMARY KEY, name text, organization_id uuid, is_active boolean NOT NULL DEFAULT true);
    CREATE TABLE alert_queue(id serial PRIMARY KEY, location_id uuid);
    CREATE TABLE email_queue(id serial PRIMARY KEY, location_id uuid);
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text, is_active boolean NOT NULL DEFAULT true, deleted_at timestamptz);
    CREATE TABLE user_locations(id serial PRIMARY KEY, user_id uuid, location_id uuid, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE user_roles(id serial PRIMARY KEY, user_id uuid, role text);
    CREATE TABLE organization_members(id serial PRIMARY KEY, organization_id uuid, user_id uuid, org_role text);
    CREATE TABLE brand_members(id serial PRIMARY KEY, brand_id uuid, user_id uuid, brand_role text);
    CREATE TABLE punch_clock_devices(id serial PRIMARY KEY, auth_user_id uuid);
    INSERT INTO organizations VALUES ('${ORG}', 'Org', true);
    INSERT INTO locations VALUES ('${L1}', 'One', '${ORG}', true), ('${L2}', 'Two', '${ORG}', true), ('${L3}', 'Old closed', '${ORG}', false);
    INSERT INTO profiles(id, full_name, is_active, deleted_at) VALUES
      ('${SOLO}','Solo',true,NULL),('${TWO_BOTH_OFF}','Two off',true,NULL),('${TWO_ONE_LIVE}','Two one live',true,NULL),
      ('${ALREADY_OFF}','Already off',false,NULL),('${DELETED}','Deleted',true,now()),('${MANUAL_LATER}','Manual later',true,NULL),('${SUPER}','Super',true,NULL);
    INSERT INTO user_locations(user_id, location_id) VALUES
      ('${SOLO}','${L1}'),('${TWO_BOTH_OFF}','${L1}'),('${TWO_BOTH_OFF}','${L3}'),('${TWO_ONE_LIVE}','${L1}'),('${TWO_ONE_LIVE}','${L2}'),
      ('${ALREADY_OFF}','${L1}'),('${DELETED}','${L1}'),('${MANUAL_LATER}','${L1}'),('${SUPER}','${L1}');
    INSERT INTO user_roles(user_id, role) VALUES ('${SUPER}','super_admin');`);
  await db.exec(readFileSync('drizzle/migrations/0095_location_org_active_switch.sql', 'utf8'));
  await db.exec(readFileSync('drizzle/migrations/0137_auto_deactivate_on_location_off.sql', 'utf8'));
  if (applyNew) await db.exec(readFileSync('drizzle/migrations/0176_restore_staff_on_store_on.sql', 'utf8'));
  await db.exec(`SET test.uid='${SUPER}'; SET test.role='authenticated'`);
  return db;
}
const active = async (db: PGlite, id: string) => (await db.query<{ a: boolean }>(`SELECT is_active a FROM profiles WHERE id='${id}'`)).rows[0].a;
const call = async (db: PGlite, sql: string) => { const rows = (await db.query<any>(sql)).rows; const row = rows[0] ?? {}; return row.r ?? row.set_location_active ?? row.set_organization_active ?? row; };

describe('restore staff when a store is turned back on (#12)', () => {
  it('restores only people auto-deactivated by that store; previously inactive stay inactive', async () => {
    const db = await setup();
    try {
      await call(db, `SELECT set_location_active('${L1}', false)`);
      expect(await active(db, SOLO)).toBe(false);
      expect(await active(db, ALREADY_OFF)).toBe(false);
      const on = await call(db, `SELECT set_location_active('${L1}', true)`);
      expect(on.staff_reactivated).toBe(3); // SOLO, TWO_BOTH_OFF, MANUAL_LATER
      expect(await active(db, SOLO)).toBe(true);
      expect(await active(db, TWO_BOTH_OFF)).toBe(true);
      expect(await active(db, ALREADY_OFF)).toBe(false);
      expect(await active(db, TWO_ONE_LIVE)).toBe(true); // never deactivated, L2 stayed on
    } finally { await db.close(); }
  }, 30000);

  it('does not restore someone an admin deactivated by hand after they were brought back', async () => {
    const db = await setup();
    try {
      await call(db, `SELECT set_location_active('${L1}', false)`);
      await db.exec(`UPDATE profiles SET is_active = true WHERE id = '${MANUAL_LATER}'`);
      await db.exec(`UPDATE profiles SET is_active = false WHERE id = '${MANUAL_LATER}'`);
      await call(db, `SELECT set_location_active('${L1}', true)`);
      expect(await active(db, MANUAL_LATER)).toBe(false);
      expect(await active(db, SOLO)).toBe(true);
    } finally { await db.close(); }
  }, 30000);

  it('does not restore a deleted employee', async () => {
    const db = await setup();
    try {
      await call(db, `SELECT set_location_active('${L1}', false)`);
      await db.exec(`UPDATE profiles SET is_active = false, deleted_at = now() WHERE id = '${SOLO}'`);
      await call(db, `SELECT set_location_active('${L1}', true)`);
      expect(await active(db, SOLO)).toBe(false);
    } finally { await db.close(); }
  }, 30000);

  it('organization switch-on restores people of the stores it turns back on', async () => {
    const db = await setup();
    try {
      await call(db, `SELECT set_organization_active('${ORG}', false)`);
      expect(await active(db, SOLO)).toBe(false);
      expect(await active(db, TWO_ONE_LIVE)).toBe(false);
      const on = await call(db, `SELECT set_organization_active('${ORG}', true)`);
      expect(on.staff_reactivated).toBeGreaterThanOrEqual(3);
      expect(await active(db, SOLO)).toBe(true);
      expect(await active(db, TWO_ONE_LIVE)).toBe(true);
      expect(await active(db, ALREADY_OFF)).toBe(false);
    } finally { await db.close(); }
  }, 30000);

  it('applying the migration does not change anyone who is inactive now', async () => {
    const db = await setup(false);
    try {
      await call(db, `SELECT set_location_active('${L1}', false)`);
      const before = (await db.query<{ h: string }>(`SELECT md5(string_agg(id::text || is_active::text, '|' ORDER BY id)) h FROM profiles`)).rows[0].h;
      await db.exec(readFileSync('drizzle/migrations/0176_restore_staff_on_store_on.sql', 'utf8'));
      const after = (await db.query<{ h: string }>(`SELECT md5(string_agg(id::text || is_active::text, '|' ORDER BY id)) h FROM profiles`)).rows[0].h;
      expect(after).toBe(before);
      expect(await active(db, SOLO)).toBe(false);
    } finally { await db.close(); }
  }, 30000);

  it('keeps the switch super-admin only', async () => {
    const db = await setup();
    try {
      const [p] = (await db.query<{ a: boolean; s: boolean }>(`SELECT
        has_function_privilege('anon','set_location_active(uuid,boolean)','EXECUTE') a,
        has_function_privilege('authenticated','_auto_reactivate_restored_staff(uuid[],uuid)','EXECUTE') s`)).rows;
      expect(p.a).toBe(false);
      expect(p.s).toBe(false);
    } finally { await db.close(); }
  }, 30000);
});
