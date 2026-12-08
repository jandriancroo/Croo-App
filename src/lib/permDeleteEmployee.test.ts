// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const file = readdirSync('drizzle/migrations').find(f => /^\d+_perm_delete_employee\.sql$/.test(f));
const sqlPath = file ? `drizzle/migrations/${file}` : process.env.PD_SQL!;
const db = new PGlite();
const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const SUPER = U(1), ORGADMIN = U(2), OTHERADMIN = U(3), TARGET = U(10), ACTIVE = U(11), TABLET = U(12), ORGADMIN_T = U(13), OPEN = U(14);
const ORG = U(100), ORG2 = U(101), LOC = U(200);
const uidTables = ['user_locations','user_roles','brand_members','push_notification_tokens','notification_preferences','user_notification_settings','user_dashboard_sections','user_schedule_preferences','availability_requests','certifications','game_high_scores','theo_read_state','croo_ai_briefing_reads'];
const fkTables: [string, string][] = [['chats','created_by'],['chat_members','user_id'],['messages','sender_id'],['employee_notes','created_by'],['shift_offers','offered_by_user_id'],['logbook_entries','created_by'],['food_safety_audits','uploaded_by'],['catering_orders','created_by'],['temporary_tasks','created_by'],['employee_writeups','created_by'],['performance_reviews','created_by'],['i9_document_requests','requested_by'],['i9_audit_log','performed_by'],['task_subtask_completions','completed_by'],['inventory_transfers','transferred_by'],['punch_clock_pairing_codes','created_by']];
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE TABLE auth.refresh_tokens(user_id text); CREATE TABLE auth.sessions(user_id uuid);
    CREATE TYPE app_role AS ENUM ('team_member','manager','admin','org_admin','super_admin');
    CREATE TABLE profiles(id uuid PRIMARY KEY, email text NOT NULL, full_name text, nickname text, phone_number text, birthday date, profile_photo_url text,
      is_active boolean, employee_pin text, pin_pending text, pin_pending_plaintext text, pin_pending_set_at timestamptz, pin_pending_set_by uuid,
      weekly_availability jsonb, ui_prefs jsonb NOT NULL DEFAULT '{}', app_version text, hourly_wage numeric);
    CREATE TABLE locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE organization_members(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, organization_id uuid, user_id uuid, org_role text);
    CREATE TABLE punch_clock_devices(id uuid DEFAULT gen_random_uuid(), auth_user_id uuid);
    CREATE TABLE time_punches(id serial PRIMARY KEY, user_id uuid, shift_id uuid, punch_type text, punch_time timestamptz);
    CREATE TABLE schedules(id uuid PRIMARY KEY, location_id uuid);
    CREATE TABLE scheduled_shifts(id uuid PRIMARY KEY, schedule_id uuid, user_id uuid, shift_date date);
    CREATE TABLE shift_reminder_log(id serial PRIMARY KEY, shift_id uuid REFERENCES scheduled_shifts(id) ON DELETE CASCADE);
    CREATE TABLE wage_history(id serial PRIMARY KEY, user_id uuid);
    CREATE TABLE toast_employee_mappings(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, croo_user_id uuid);
    ${uidTables.filter(t => t !== 'user_locations').map(t => `CREATE TABLE ${t}(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid${t==='user_roles'?', role app_role':''});`).join('\n')}
    CREATE TABLE user_locations(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid, location_id uuid);
    ${fkTables.filter(([t]) => t !== 'chat_members' && t !== 'shift_offers').map(([t, c]) => `CREATE TABLE ${t}(id serial PRIMARY KEY, ${c} uuid${t==='i9_audit_log'?', employee_id uuid':''});`).join('\n')}
    CREATE TABLE chat_members(id serial PRIMARY KEY, user_id uuid);
    CREATE TABLE shift_offers(id serial PRIMARY KEY, shift_id uuid, offered_by_user_id uuid);
    CREATE FUNCTION is_super_admin(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=u AND role='super_admin') $$;
    CREATE FUNCTION is_org_admin(u uuid, o uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM organization_members WHERE user_id=u AND organization_id=o AND org_role='admin') $$;
    CREATE FUNCTION _location_business_date(l uuid) RETURNS date LANGUAGE sql AS $$ SELECT DATE '2026-12-08' $$;
    INSERT INTO profiles(id,email,full_name,is_active) VALUES ('${U(50)}','old@x','Old Inactive',false);
    INSERT INTO chats(created_by) VALUES ('${U(50)}');`);
  await db.exec(readFileSync(sqlPath, 'utf8'));
  const fn = readdirSync('drizzle/migrations').find(f => /^\d+_perm_delete_former_name\.sql$/.test(f));
  if (fn) await db.exec(readFileSync(`drizzle/migrations/${fn}`, 'utf8'));
}, 60000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(`TRUNCATE profiles, organization_members, user_roles, user_locations, time_punches, scheduled_shifts, shift_offers, wage_history, punch_clock_devices, certifications, shift_reminder_log, backup_permdelete_20261208.perm_delete_rows, backup_permdelete_20261208.perm_delete_audit;
    INSERT INTO locations VALUES ('${LOC}','${ORG}') ON CONFLICT DO NOTHING; INSERT INTO schedules VALUES ('${U(300)}','${LOC}') ON CONFLICT DO NOTHING;
    INSERT INTO profiles(id,email,full_name,is_active,employee_pin,phone_number,birthday,profile_photo_url) VALUES
      ('${SUPER}','s@x','Super',true,null,null,null,null),('${ORGADMIN}','o@x','Org',true,null,null,null,null),('${OTHERADMIN}','p@x','Other',true,null,null,null,null),
      ('${TARGET}','t@x','Tara Target',false,'1234','555','2000-01-02','https://x/storage/v1/object/public/profile-photos/temp/1.jpg'),
      ('${ACTIVE}','a@x','Active',true,null,null,null,null),('${TABLET}','d@x','Tablet',false,null,null,null,null),
      ('${ORGADMIN_T}','oa@x','OrgAdminT',false,null,null,null,null),('${OPEN}','op@x','Open',false,null,null,null,null);
    INSERT INTO user_roles(user_id,role) VALUES ('${SUPER}','super_admin'),('${ORGADMIN}','org_admin'),('${TARGET}','team_member');
    INSERT INTO organization_members(organization_id,user_id,org_role) VALUES ('${ORG}','${ORGADMIN}','admin'),('${ORG2}','${OTHERADMIN}','admin'),('${ORG}','${ORGADMIN_T}','admin');
    INSERT INTO user_locations(user_id,location_id) SELECT id,'${LOC}' FROM profiles WHERE id IN ('${TARGET}','${ACTIVE}','${TABLET}','${OPEN}');
    INSERT INTO punch_clock_devices(auth_user_id) VALUES ('${TABLET}');
    INSERT INTO time_punches(user_id,punch_type,punch_time) VALUES ('${OPEN}','clock_in',now());
    INSERT INTO time_punches(user_id,shift_id,punch_type,punch_time) VALUES ('${TARGET}','${U(401)}','clock_in','2026-12-08 09:00'),('${TARGET}','${U(401)}','clock_out','2026-12-08 12:00');
    INSERT INTO scheduled_shifts VALUES ('${U(400)}','${U(300)}','${TARGET}','2026-12-01'),('${U(401)}','${U(300)}','${TARGET}','2026-12-08'),('${U(402)}','${U(300)}','${TARGET}','2026-12-20');
    INSERT INTO shift_reminder_log(shift_id) VALUES ('${U(402)}');
    INSERT INTO wage_history(user_id) VALUES ('${TARGET}'); INSERT INTO certifications(user_id) VALUES ('${TARGET}');`);
});
const run = async (caller: string, target: string) => {
  try { return { ok: (await db.query(`SELECT perm_delete_employee($1,$2) r`, [caller, target])).rows[0] as any }; }
  catch (e: any) { return { code: e.code, message: e.message }; }
};
it('refuses non-admins, other-org admins, self, active, tablets, org admins and open clock-ins', async () => {
  expect((await run(ACTIVE, TARGET)).code).toBe('PD403');
  expect((await run(OTHERADMIN, TARGET)).code).toBe('PD403');
  expect((await run(SUPER, SUPER)).code).toBe('PD403');
  expect((await run(SUPER, ORGADMIN_T)).code).toBe('PD403');
  expect((await run(SUPER, TABLET)).code).toBe('PD403');
  expect(await run(SUPER, ACTIVE)).toMatchObject({ code: 'PD409', message: 'Deactivate this person first' });
  expect((await run(SUPER, OPEN)).code).toBe('PD409');
  expect((await db.query(`SELECT count(*)::int n FROM backup_permdelete_20261208.perm_delete_audit`)).rows[0]).toEqual({ n: 0 });
});
it('refuses when a future shift has an offer, changing nothing', async () => {
  await db.exec(`INSERT INTO shift_offers(shift_id,offered_by_user_id) VALUES ('${U(402)}','${TARGET}')`);
  expect(await run(ORGADMIN, TARGET)).toMatchObject({ code: 'PD409', message: "Cancel this person's open shift offers first" });
  expect((await db.query(`SELECT count(*)::int n FROM scheduled_shifts`)).rows[0]).toEqual({ n: 3 });
});
it('org admin deletes: scrubs profile, keeps history and PIN, deletes only future unpunched shifts', async () => {
  const before = (await db.query(`SELECT * FROM time_punches ORDER BY id`)).rows;
  const r = await run(ORGADMIN, TARGET);
  expect(r.ok.r.row_counts).toMatchObject({ scheduled_shifts: 1, user_locations: 1, user_roles: 1, certifications: 1 });
  expect((await db.query(`SELECT * FROM time_punches ORDER BY id`)).rows).toEqual(before);
  expect((await db.query(`SELECT id FROM scheduled_shifts ORDER BY id`)).rows.map((x: any) => x.id)).toEqual([U(400), U(401)]);
  expect((await db.query(`SELECT count(*)::int n FROM wage_history`)).rows[0]).toEqual({ n: 1 });
  const p = (await db.query(`SELECT full_name,email,phone_number,birthday,profile_photo_url,employee_pin,is_active,deleted_by FROM profiles WHERE id=$1`, [TARGET])).rows[0];
  expect(p).toEqual({ full_name: 'Former employee', email: `former-${TARGET}@deleted.invalid`, phone_number: null, birthday: null, profile_photo_url: null, employee_pin: '1234', is_active: false, deleted_by: ORGADMIN });
  const backup = (await db.query(`SELECT row_data FROM backup_permdelete_20261208.perm_delete_rows WHERE source_table='profiles'`)).rows[0] as any;
  expect(Object.keys(backup.row_data).some(k => k.includes('pin'))).toBe(false);
  expect((await run(SUPER, TARGET)).code).toBe('PD409');
  expect((await db.query(`SELECT full_name, former_name FROM profiles WHERE id=$1`, [TARGET])).rows[0]).toEqual({ full_name: 'Former employee', former_name: 'Tara Target' });
});
it('restore puts the profile and deleted rows back', async () => {
  const r = await run(SUPER, TARGET);
  await db.query(`SELECT perm_delete_employee_restore($1)`, [r.ok.r.audit_id]);
  const p = (await db.query(`SELECT full_name,phone_number,deleted_at FROM profiles WHERE id=$1`, [TARGET])).rows[0];
  expect(p).toEqual({ full_name: 'Tara Target', phone_number: '555', deleted_at: null });
  expect((await db.query(`SELECT former_name FROM profiles WHERE id=$1`, [TARGET])).rows[0]).toEqual({ former_name: null });
  expect((await db.query(`SELECT count(*)::int n FROM scheduled_shifts`)).rows[0]).toEqual({ n: 3 });
  expect((await db.query(`SELECT count(*)::int n FROM shift_reminder_log`)).rows[0]).toEqual({ n: 1 });
  expect((await db.query(`SELECT count(*)::int n FROM user_locations WHERE user_id=$1`, [TARGET])).rows[0]).toEqual({ n: 1 });
});
it('migration snapshot captured inactive links without PINs; functions are service-role only', async () => {
  expect((await db.query(`SELECT source_table FROM backup_permdelete_20261208.fk_snapshot`)).rows).toEqual([{ source_table: 'chats' }]);
  for (const f of ['perm_delete_employee(uuid,uuid)', 'perm_delete_employee_restore(uuid)']) {
    const g = (await db.query(`SELECT has_function_privilege('anon','public.${f}','EXECUTE') a, has_function_privilege('authenticated','public.${f}','EXECUTE') b, has_function_privilege('service_role','public.${f}','EXECUTE') c`)).rows[0];
    expect(g).toEqual({ a: false, b: false, c: true });
  }
});
