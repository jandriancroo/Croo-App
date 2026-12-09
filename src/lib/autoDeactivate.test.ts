// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Rule (Jordan, 2026-12-08): switching a store OFF deactivates people whose only stores are now off.
// Not retroactive, skips super/org/brand admins and tablet logins, switching back ON reactivates nobody.
const ORG = '00000000-0000-0000-0000-0000000000a1';
const L1 = '00000000-0000-0000-0000-0000000000b1';
const L2 = '00000000-0000-0000-0000-0000000000b2';
const L3 = '00000000-0000-0000-0000-0000000000b3'; // already off before the test
const SUPER = '00000000-0000-0000-0000-000000000001';
const u = (n: number) => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, '0')}`;
const SOLO = u(1), TWO_BOTH_OFF = u(2), TWO_ONE_LIVE = u(3), ORG_ADMIN_ROLE = u(4), ORG_MEMBER_ADMIN = u(5),
  BRAND_ADMIN = u(6), TABLET = u(7), ALREADY_OFF = u(8), DELETED = u(9), NO_STORE = u(10), OLD_ORPHAN = u(11);

async function setup() {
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
    INSERT INTO organizations VALUES ('${ORG}', 'HH Blaze Inc', true);
    INSERT INTO locations VALUES ('${L1}', 'Anaheim', '${ORG}', true), ('${L2}', 'Second', '${ORG}', true), ('${L3}', 'Old closed', '${ORG}', false);
    INSERT INTO profiles(id, full_name, is_active, deleted_at) VALUES
      ('${SOLO}','Solo',true,NULL),('${TWO_BOTH_OFF}','Two off',true,NULL),('${TWO_ONE_LIVE}','Two one live',true,NULL),
      ('${ORG_ADMIN_ROLE}','Org admin role',true,NULL),('${ORG_MEMBER_ADMIN}','Org member admin',true,NULL),('${BRAND_ADMIN}','Brand admin',true,NULL),
      ('${TABLET}','Tablet',true,NULL),('${ALREADY_OFF}','Already off',false,NULL),('${DELETED}','Deleted',true,now()),
      ('${NO_STORE}','No store rows',true,NULL),('${OLD_ORPHAN}','Old orphan',true,NULL),('${SUPER}','Super',true,NULL);
    INSERT INTO user_locations(user_id, location_id) VALUES
      ('${SOLO}','${L1}'),('${TWO_BOTH_OFF}','${L1}'),('${TWO_BOTH_OFF}','${L3}'),('${TWO_ONE_LIVE}','${L1}'),('${TWO_ONE_LIVE}','${L2}'),
      ('${ORG_ADMIN_ROLE}','${L1}'),('${ORG_MEMBER_ADMIN}','${L1}'),('${BRAND_ADMIN}','${L1}'),('${TABLET}','${L1}'),
      ('${ALREADY_OFF}','${L1}'),('${DELETED}','${L1}'),('${OLD_ORPHAN}','${L3}'),('${SUPER}','${L1}');
    INSERT INTO user_roles(user_id, role) VALUES ('${ORG_ADMIN_ROLE}','org_admin'),('${SUPER}','super_admin');
    INSERT INTO organization_members(organization_id, user_id, org_role) VALUES ('${ORG}','${ORG_MEMBER_ADMIN}','admin');
    INSERT INTO brand_members(brand_id, user_id, brand_role) VALUES ('${ORG}','${BRAND_ADMIN}','admin');
    INSERT INTO punch_clock_devices(auth_user_id) VALUES ('${TABLET}');`);
  await db.exec(readFileSync('drizzle/migrations/0095_location_org_active_switch.sql', 'utf8'));
  await db.exec(readFileSync('drizzle/migrations/0137_auto_deactivate_on_location_off.sql', 'utf8'));
  await db.exec(`SET test.uid='${SUPER}'; SET test.role='authenticated'`);
  return db;
}
const active = async (db: PGlite, id: string) => (await db.query<{ a: boolean }>(`SELECT is_active a FROM profiles WHERE id='${id}'`)).rows[0].a;

describe('auto-deactivate when a store is switched off', () => {
  it('deactivates only people whose every store is now off, logs them, returns the count', async () => {
    const db = await setup();
    try {
      const r = (await db.query<{ r: { staff_deactivated: number } }>(`SELECT set_location_active('${L1}', false) r`)).rows[0].r;
      expect(r.staff_deactivated).toBe(2); // SOLO + TWO_BOTH_OFF
      expect(await active(db, SOLO)).toBe(false);
      expect(await active(db, TWO_BOTH_OFF)).toBe(false);
      expect(await active(db, TWO_ONE_LIVE)).toBe(true);
      const log = (await db.query<{ user_id: string }>(`SELECT user_id FROM auto_deactivation_log ORDER BY user_id`)).rows.map((x) => x.user_id);
      expect(log).toEqual([SOLO, TWO_BOTH_OFF].sort());
      expect((await db.query<{ n: number }>(`SELECT count(*)::int n FROM auto_deactivation_log WHERE actor='${SUPER}'`)).rows[0].n).toBe(2);
    } finally { await db.close(); }
  }, 30000);

  it('skips super admins, org/brand admins, tablet logins, deleted, already-off and people with no store rows', async () => {
    const db = await setup();
    try {
      await db.query(`SELECT set_location_active('${L1}', false)`);
      for (const id of [SUPER, ORG_ADMIN_ROLE, ORG_MEMBER_ADMIN, BRAND_ADMIN, TABLET, NO_STORE]) expect(await active(db, id)).toBe(true);
      expect((await db.query<{ n: number }>(`SELECT count(*)::int n FROM auto_deactivation_log WHERE user_id IN ('${ALREADY_OFF}','${DELETED}')`)).rows[0].n).toBe(0);
    } finally { await db.close(); }
  }, 30000);

  it('is not retroactive: people already stranded by an older switch-off are untouched', async () => {
    const db = await setup();
    try {
      await db.query(`SELECT set_location_active('${L1}', false)`);
      expect(await active(db, OLD_ORPHAN)).toBe(true);
      const again = (await db.query<{ r: { staff_deactivated: number } }>(`SELECT set_location_active('${L1}', false) r`)).rows[0].r;
      expect(again.staff_deactivated).toBe(0);
      const l3 = (await db.query<{ r: { staff_deactivated: number } }>(`SELECT set_location_active('${L3}', false) r`)).rows[0].r;
      expect(l3.staff_deactivated).toBe(0);
      expect(await active(db, OLD_ORPHAN)).toBe(true);
    } finally { await db.close(); }
  }, 30000);

  it('switching a store back on reactivates nobody', async () => {
    const db = await setup();
    try {
      await db.query(`SELECT set_location_active('${L1}', false)`);
      const on = (await db.query<{ r: { staff_deactivated: number } }>(`SELECT set_location_active('${L1}', true) r`)).rows[0].r;
      expect(on.staff_deactivated).toBe(0);
      expect(await active(db, SOLO)).toBe(false);
    } finally { await db.close(); }
  }, 30000);

  it('organization switch-off applies the same rule to every store it turns off', async () => {
    const db = await setup();
    try {
      const r = (await db.query<{ r: { staff_deactivated: number; locations_changed: number } }>(`SELECT set_organization_active('${ORG}', false) r`)).rows[0].r;
      expect(r.locations_changed).toBe(2); // L1, L2 (L3 was already off)
      expect(r.staff_deactivated).toBe(3); // SOLO, TWO_BOTH_OFF, TWO_ONE_LIVE (both stores now off)
      expect(await active(db, TWO_ONE_LIVE)).toBe(false);
      expect(await active(db, OLD_ORPHAN)).toBe(true);
      expect(await active(db, ORG_ADMIN_ROLE)).toBe(true);
    } finally { await db.close(); }
  }, 30000);

  it('only a super admin can switch, and the helper and log are closed to the browser', async () => {
    const db = await setup();
    try {
      await db.exec(`SET test.uid='${SOLO}'`);
      await expect(db.query(`SELECT set_location_active('${L1}', false)`)).rejects.toMatchObject({ code: '42501' });
      expect(await active(db, SOLO)).toBe(true);
      const priv = (await db.query<{ a: boolean; b: boolean; c: boolean }>(`SELECT
        has_function_privilege('authenticated','_auto_deactivate_orphaned_staff(uuid[],uuid)','EXECUTE') a,
        has_table_privilege('authenticated','auto_deactivation_log','INSERT') b,
        has_table_privilege('anon','auto_deactivation_log','SELECT') c`)).rows[0];
      expect(priv).toEqual({ a: false, b: false, c: false });
    } finally { await db.close(); }
  }, 30000);
});
