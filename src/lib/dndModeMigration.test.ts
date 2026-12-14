// @vitest-environment node
// Off-the-clock mode (migration 0142_off_the_clock_notifications): switch rules, alerts list privacy, on a real Postgres (PGlite).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DDM = 'e3ccd1b4-a3dc-44bf-8914-3f17ef5641f2';
const OTHER_ORG = '99999999-0000-0000-0000-000000000001';
const OWNER = '00000000-0000-0000-0000-0000000000a1';   // org_admin (Dave)
const GM = '00000000-0000-0000-0000-0000000000a2';      // admin (Joey)
const CREW = '00000000-0000-0000-0000-0000000000a3';    // team_member
const OTHER_CREW = '00000000-0000-0000-0000-0000000000a4'; // team_member in another org

const sql = readFileSync('drizzle/migrations/0142_off_the_clock_notifications.sql', 'utf8');
const head = sql.slice(0, sql.indexOf('CREATE OR REPLACE FUNCTION public._shift_offer_push'));
const seed = sql.slice(sql.indexOf('INSERT INTO public.role_dnd_settings'));

async function setup() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
    CREATE TABLE organizations(id uuid PRIMARY KEY, name text);
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE TABLE org_members(user_id uuid, organization_id uuid);
    CREATE FUNCTION is_super_admin(u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=u AND role='super_admin') $$;
    CREATE FUNCTION is_org_member(u uuid, o uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM org_members WHERE user_id=u AND organization_id=o) $$;
    CREATE FUNCTION is_org_admin(u uuid, o uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_roles ur JOIN org_members m ON m.user_id=ur.user_id WHERE ur.user_id=u AND m.organization_id=o AND ur.role='org_admin') $$;
    INSERT INTO auth.users VALUES ('${OWNER}'),('${GM}'),('${CREW}'),('${OTHER_CREW}');
    INSERT INTO organizations VALUES ('${DDM}','DDM Pizza'),('${OTHER_ORG}','Other Org');
    INSERT INTO user_roles VALUES ('${OWNER}','org_admin'),('${GM}','admin'),('${CREW}','team_member'),('${OTHER_CREW}','team_member');
    INSERT INTO org_members VALUES ('${OWNER}','${DDM}'),('${GM}','${DDM}'),('${CREW}','${DDM}'),('${OTHER_CREW}','${OTHER_ORG}');`);
  await db.exec(head);
  await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON role_dnd_settings, notification_inbox TO authenticated;`);
  await db.exec(seed);
  return db;
}
const as = (db: PGlite, uid: string) => db.exec(`RESET ROLE; SET test.uid = '${uid}'; SET ROLE authenticated`);
const admin = (db: PGlite) => db.exec(`RESET ROLE`);

describe('off-the-clock mode migration', () => {
  it('seeds DDM Pizza on for admin and below, never for owner roles, other orgs off', async () => {
    const db = await setup(); await admin(db);
    const rows = (await db.query<{ role: string }>(`SELECT role FROM role_dnd_settings WHERE organization_id='${DDM}' AND enabled ORDER BY role`)).rows.map(r => r.role);
    expect(rows).toContain('admin'); expect(rows).toContain('team_member');
    expect(rows).not.toContain('org_admin'); expect(rows).not.toContain('super_admin');
    expect((await db.query(`SELECT 1 FROM role_dnd_settings WHERE organization_id='${OTHER_ORG}'`)).rows).toHaveLength(0);
  });

  it('my_dnd_on: on for DDM staff, off for the owner and for other orgs', async () => {
    const db = await setup();
    const on = async (u: string) => { await as(db, u); return (await db.query<{ v: boolean }>(`SELECT my_dnd_on() v`)).rows[0].v; };
    expect(await on(CREW)).toBe(true);
    expect(await on(GM)).toBe(true);
    expect(await on(OWNER)).toBe(false);
    expect(await on(OTHER_CREW)).toBe(false);
  });

  it('only the owner can change the switch; a location admin cannot turn it off for themselves', async () => {
    const db = await setup();
    await as(db, GM);
    await db.query(`UPDATE role_dnd_settings SET enabled=false WHERE organization_id='${DDM}' AND role='admin'`);
    await admin(db);
    expect((await db.query<{ enabled: boolean }>(`SELECT enabled FROM role_dnd_settings WHERE organization_id='${DDM}' AND role='admin'`)).rows[0].enabled).toBe(true);
    await as(db, OWNER);
    await db.query(`UPDATE role_dnd_settings SET enabled=false WHERE organization_id='${DDM}' AND role='admin'`);
    await admin(db);
    expect((await db.query<{ enabled: boolean }>(`SELECT enabled FROM role_dnd_settings WHERE organization_id='${DDM}' AND role='admin'`)).rows[0].enabled).toBe(false);
  });

  it('alerts list is private, read-only for people, and mark-seen only touches own rows', async () => {
    const db = await setup(); await admin(db);
    await db.exec(`INSERT INTO notification_inbox(user_id, notification_type, headline, held, dedupe_key) VALUES
      ('${CREW}','read_and_sign','New document to read & sign',true,'a'),('${OTHER_CREW}','chat_messages','Hi',false,'b')`);
    await as(db, CREW);
    expect((await db.query(`SELECT * FROM notification_inbox`)).rows).toHaveLength(1);
    await expect(db.query(`INSERT INTO notification_inbox(user_id, notification_type, headline, dedupe_key) VALUES ('${CREW}','x','y','z')`)).rejects.toThrow();
    await db.query(`SELECT mark_inbox_seen()`);
    await admin(db);
    const seen = (await db.query<{ user_id: string; seen: boolean }>(`SELECT user_id, seen_at IS NOT NULL seen FROM notification_inbox`)).rows;
    expect(seen.find(r => r.user_id === CREW)?.seen).toBe(true);
    expect(seen.find(r => r.user_id === OTHER_CREW)?.seen).toBe(false);
  });
});
