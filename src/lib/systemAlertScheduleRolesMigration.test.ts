// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// PGlite tests for 0170 system alert role scoping + scheduled publish.
// Base schema = live 0064 + 0065 + 0066 + 0168, with the live has_role_or_higher hierarchy.

const u = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const L = (n: number) => '10000000-0000-0000-0000-' + String(n).padStart(12, '0');
const georgetown = L(1), hayward = L(2);
const superAdmin = u(1);
const crew = u(2);        // team_member, Georgetown
const shiftMgr = u(3);    // shift_manager, Georgetown
const schedMgr = u(4);    // scheduling_manager, Georgetown
const manager = u(5);     // manager, Georgetown
const gm = u(6);          // general_manager, Georgetown
const admin = u(7);       // admin, Georgetown
const orgAdmin = u(8);    // org_admin, Georgetown
const haywardCrew = u(9); // team_member, Hayward
const haywardMgr = u(10); // manager, Hayward

const read = (p: string) => readFileSync(p, 'utf8');
const m0168 = read('supabase/migrations/0168_system_alerts_location_scoping.sql');
const migration = read('supabase/migrations/0170_system_alerts_schedule_and_roles.sql');
const undo = read('SHARED_WORKSPACE/undo/0170_system_alerts_schedule_and_roles.down.sql');

const BASE = [
  "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;",
  "GRANT USAGE ON SCHEMA auth TO authenticated, anon;",
  "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;",
  "CREATE TABLE user_roles(user_id uuid, role text);",
  "CREATE TABLE user_locations(user_id uuid, location_id uuid);",
  "CREATE TABLE locations(id uuid PRIMARY KEY, name text);",
  "GRANT SELECT ON user_locations, user_roles, locations TO authenticated;",
  "CREATE SCHEMA storage; CREATE TABLE storage.objects(id uuid, bucket_id text);",
  // Live definition (20260804 migration).
  `CREATE FUNCTION public.has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role = ANY(
      CASE _minimum_role
        WHEN 'team_member' THEN ARRAY['team_member','shift_manager_in_training','shift_manager','manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin']
        WHEN 'shift_manager' THEN ARRAY['shift_manager_in_training','shift_manager','manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin']
        WHEN 'manager' THEN ARRAY['manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin']
        WHEN 'general_manager' THEN ARRAY['general_manager','admin','org_admin','fbc','brand_admin','super_admin']
        WHEN 'admin' THEN ARRAY['admin','org_admin','fbc','brand_admin','super_admin']
        WHEN 'org_admin' THEN ARRAY['org_admin','fbc','brand_admin','super_admin']
        WHEN 'super_admin' THEN ARRAY['super_admin']
        ELSE ARRAY[]::text[] END)) $$;`,
].join('\n');

let db: PGlite;
async function root() { await db.exec('RESET ROLE'); }
async function asUser(id: string | null) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify(id ? { sub: id, role: 'authenticated' } : {})]);
  await db.exec('SET ROLE authenticated');
}
async function visibleTitles(id: string | null) {
  await asUser(id);
  const r = await db.query<{ title: string }>('SELECT title FROM system_alerts ORDER BY title');
  await root();
  return r.rows.map(x => x.title);
}
async function nextTitles(id: string | null) {
  await asUser(id);
  const r = await db.query<{ title: string }>('SELECT title FROM get_next_system_alert()');
  await root();
  return r.rows.map(x => x.title);
}
async function sees(id: string, title: string) { return (await visibleTitles(id)).includes(title); }

async function insertAlert(title: string, opts: { audience?: string; status?: string; locationIds?: string[] | null; minRole?: string | null; scheduledSql?: string } = {}) {
  await root();
  const audience = opts.audience ?? 'all';
  const status = opts.status ?? 'draft';
  const scope = opts.locationIds ? `'{${opts.locationIds.join(',')}}'::uuid[]` : 'NULL';
  const role = opts.minRole ? `'${opts.minRole}'` : 'NULL';
  const sched = opts.scheduledSql ?? 'NULL';
  await db.exec(`INSERT INTO system_alerts (title, audience, status, created_by, location_ids, min_role, scheduled_for) VALUES ('${title}', '${audience}', '${status}', '${superAdmin}', ${scope}, ${role}, ${sched})`);
}
async function row(title: string) {
  await root();
  return (await db.query<{ id: string; status: string; scheduled_for: string | null; published_at: string | null }>(`SELECT id, status, scheduled_for::text, published_at::text FROM system_alerts WHERE title = '${title}'`)).rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(read('drizzle/migrations/0064_reusable_system_alerts.sql'));
  await db.exec(read('drizzle/migrations/0065_system_alert_safe_defaults.sql'));
  await db.exec(read('drizzle/migrations/0066_system_alert_hero_media.sql'));
  await db.exec(
    `INSERT INTO user_roles VALUES ('${superAdmin}','super_admin'),('${crew}','team_member'),('${shiftMgr}','shift_manager'),('${schedMgr}','scheduling_manager'),('${manager}','manager'),('${gm}','general_manager'),('${admin}','admin'),('${orgAdmin}','org_admin'),('${haywardCrew}','team_member'),('${haywardMgr}','manager');` +
    `INSERT INTO locations VALUES ('${georgetown}','Georgetown'),('${hayward}','Hayward');` +
    `INSERT INTO user_locations VALUES ('${crew}','${georgetown}'),('${shiftMgr}','${georgetown}'),('${schedMgr}','${georgetown}'),('${manager}','${georgetown}'),('${gm}','${georgetown}'),('${admin}','${georgetown}'),('${orgAdmin}','${georgetown}'),('${haywardCrew}','${hayward}'),('${haywardMgr}','${hayward}');` +
    `INSERT INTO system_alerts (title, audience, status, created_by, published_at) VALUES ('Old everyone', 'all', 'published', '${superAdmin}', now() - interval '2 days');`,
  );
  await db.exec(m0168);
  await db.exec("INSERT INTO system_alerts (title, audience, status, created_by, published_at, location_ids) VALUES ('Old geo', 'all', 'published', '" + superAdmin + "', now() - interval '1 day', '{" + georgetown + "}')");
  await db.exec(migration);
}, 60000);
afterAll(async () => { await db?.close(); });

describe('0170 — columns and constraints', () => {
  it('adds nullable min_role and scheduled_for; existing rows stay NULL', async () => {
    const cols = await db.query<{ column_name: string; is_nullable: string }>("SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'system_alerts' AND column_name IN ('min_role','scheduled_for') ORDER BY column_name");
    expect(cols.rows).toEqual([{ column_name: 'min_role', is_nullable: 'YES' }, { column_name: 'scheduled_for', is_nullable: 'YES' }]);
    const n = await db.query<{ n: number }>('SELECT count(*)::int n FROM system_alerts WHERE min_role IS NOT NULL OR scheduled_for IS NOT NULL');
    expect(n.rows[0].n).toBe(0);
  });

  it('min_role only accepts manager / admin', async () => {
    await expect(insertAlert('Bad role', { minRole: 'shift_manager' })).rejects.toThrow(/system_alert_min_role_valid/);
    await expect(insertAlert('Bad role 2', { minRole: 'super_admin' })).rejects.toThrow(/system_alert_min_role_valid/);
  });

  it("'Only me (test)' alerts keep min_role NULL", async () => {
    await expect(insertAlert('Test role', { audience: 'super_admin', minRole: 'manager' })).rejects.toThrow(/system_alert_test_audience_all_roles/);
  });

  it('rejects a schedule in the past when set', async () => {
    await expect(insertAlert('Past', { scheduledSql: "now() - interval '1 day'" })).rejects.toThrow(/future/);
  });
});

describe('0170 — role scoping', () => {
  beforeAll(async () => {
    await insertAlert('Managers note', { status: 'published', minRole: 'manager' });
    await insertAlert('Admins note', { status: 'published', minRole: 'admin' });
    await insertAlert('Geo managers', { status: 'published', minRole: 'manager', locationIds: [georgetown] });
    await insertAlert('Managers draft', { status: 'draft', minRole: 'manager' });
  });

  it('everyone alert still reaches everyone', async () => {
    for (const who of [crew, shiftMgr, manager, admin]) expect(await sees(who, 'Old everyone')).toBe(true);
  });

  it('Managers & up: manager, GM, admin, org admin, super admin yes; team member, shift manager, scheduling manager no', async () => {
    for (const who of [manager, gm, admin, orgAdmin, superAdmin]) expect(await sees(who, 'Managers note')).toBe(true);
    for (const who of [crew, shiftMgr, schedMgr]) expect(await sees(who, 'Managers note')).toBe(false);
  });

  it('Admins & Owners: admin, org admin, super admin yes; manager and GM no', async () => {
    for (const who of [admin, orgAdmin, superAdmin]) expect(await sees(who, 'Admins note')).toBe(true);
    for (const who of [manager, gm, crew]) expect(await sees(who, 'Admins note')).toBe(false);
  });

  it('role scope combines with location scope (0168)', async () => {
    expect(await sees(manager, 'Geo managers')).toBe(true);
    expect(await sees(haywardMgr, 'Geo managers')).toBe(false);
    expect(await sees(crew, 'Geo managers')).toBe(false);
    expect(await sees(haywardCrew, 'Old geo')).toBe(false);
  });

  it('role-scoped drafts never reach anyone but super admins', async () => {
    expect(await sees(manager, 'Managers draft')).toBe(false);
    expect(await sees(superAdmin, 'Managers draft')).toBe(true);
  });

  it('Dash popup respects role scope', async () => {
    expect(await nextTitles(crew)).toEqual(['Old geo']);
    expect(await nextTitles(manager)).toEqual(['Geo managers']);
  });

  it('receipts: below-role users cannot record a role-scoped alert', async () => {
    const id = (await row('Managers note')).id;
    await asUser(crew);
    await expect(db.query('INSERT INTO system_alert_receipts (alert_id, user_id) VALUES ($1, $2)', [id, crew])).rejects.toThrow(/row-level security/);
    await asUser(manager);
    await db.query('INSERT INTO system_alert_receipts (alert_id, user_id) VALUES ($1, $2)', [id, manager]);
    await root();
  });

  it('role scope locks once live', async () => {
    await expect(db.exec("UPDATE system_alerts SET min_role = NULL WHERE title = 'Admins note'")).rejects.toThrow(/Published alerts cannot be edited/);
  });
});

describe('0170 — scheduled publish', () => {
  beforeAll(async () => {
    await insertAlert('Later all', { status: 'published', scheduledSql: "now() + interval '2 hours'" });
    await insertAlert('Planned draft', { status: 'draft', scheduledSql: "now() + interval '3 hours'" });
  });

  it('shipping a future-scheduled draft sets published_at to the scheduled time', async () => {
    const r = await db.query<{ same: boolean }>("SELECT published_at = scheduled_for AS same FROM system_alerts WHERE title = 'Later all'");
    expect(r.rows[0].same).toBe(true);
  });

  it('a scheduled alert is hidden from everyone except super admins until its time', async () => {
    for (const who of [crew, manager, admin, haywardCrew]) expect(await sees(who, 'Later all')).toBe(false);
    expect(await sees(superAdmin, 'Later all')).toBe(true);
    expect(await nextTitles(crew)).not.toContain('Later all');
    expect(await nextTitles(superAdmin)).not.toContain('Later all');
  });

  it('nobody can record a receipt for a scheduled alert early', async () => {
    const id = (await row('Later all')).id;
    await asUser(crew);
    await expect(db.query('INSERT INTO system_alert_receipts (alert_id, user_id) VALUES ($1, $2)', [id, crew])).rejects.toThrow(/row-level security/);
    await root();
  });

  it('a draft with a planned time stays a draft (hidden)', async () => {
    expect(await sees(crew, 'Planned draft')).toBe(false);
  });

  it('while scheduled: content locked, reschedule allowed, and published_at follows', async () => {
    await expect(db.exec("UPDATE system_alerts SET title = 'Renamed' WHERE title = 'Later all'")).rejects.toThrow(/Move it back to draft first/);
    await expect(db.exec("UPDATE system_alerts SET min_role = 'manager' WHERE title = 'Later all'")).rejects.toThrow(/Move it back to draft first/);
    await expect(db.exec("UPDATE system_alerts SET scheduled_for = now() - interval '1 hour' WHERE title = 'Later all'")).rejects.toThrow(/future/);
    await db.exec("UPDATE system_alerts SET scheduled_for = now() + interval '5 hours' WHERE title = 'Later all'");
    const r = await db.query<{ same: boolean }>("SELECT published_at = scheduled_for AS same FROM system_alerts WHERE title = 'Later all'");
    expect(r.rows[0].same).toBe(true);
  });

  it('while scheduled: can move back to draft (published_at cleared), edit, and ship again', async () => {
    await db.exec("UPDATE system_alerts SET status = 'draft' WHERE title = 'Later all'");
    let r = await row('Later all');
    expect(r.status).toBe('draft');
    expect(r.published_at).toBeNull();
    expect(r.scheduled_for).not.toBeNull();
    await db.exec("UPDATE system_alerts SET title = 'Later all edited' WHERE title = 'Later all'");
    await db.exec("UPDATE system_alerts SET title = 'Later all' WHERE title = 'Later all edited'");
    await db.exec("UPDATE system_alerts SET status = 'published' WHERE title = 'Later all'");
    expect(await sees(crew, 'Later all')).toBe(false);
  });

  it('while scheduled: can cancel (retire); retired stays hidden and locked', async () => {
    await insertAlert('Cancel me', { status: 'published', scheduledSql: "now() + interval '1 hour'" });
    await db.exec("UPDATE system_alerts SET status = 'retired' WHERE title = 'Cancel me'");
    expect((await row('Cancel me')).status).toBe('retired');
    await expect(db.exec("UPDATE system_alerts SET status = 'draft' WHERE title = 'Cancel me'")).rejects.toThrow(/Retired alerts cannot be republished/);
  });

  it('once the scheduled time arrives it goes live by itself (no cron) and then locks', async () => {
    // Simulate time passing: move the schedule into the past as the table owner with the guard disabled.
    await root();
    await db.exec('ALTER TABLE system_alerts DISABLE TRIGGER guard_system_alert_update');
    await db.exec("UPDATE system_alerts SET scheduled_for = now() - interval '1 minute', published_at = now() - interval '1 minute' WHERE title = 'Later all'");
    await db.exec('ALTER TABLE system_alerts ENABLE TRIGGER guard_system_alert_update');
    expect(await sees(crew, 'Later all')).toBe(true);
    await expect(db.exec("UPDATE system_alerts SET status = 'draft' WHERE title = 'Managers note'")).rejects.toThrow(/Published alerts cannot return to draft/);
    await expect(db.exec("UPDATE system_alerts SET scheduled_for = now() + interval '1 day' WHERE title = 'Later all'")).rejects.toThrow(/Published alerts cannot be edited/);
  });

  it('live alerts still cannot go back to draft; retiring still works', async () => {
    await expect(db.exec("UPDATE system_alerts SET status = 'draft' WHERE title = 'Old everyone'")).rejects.toThrow(/Published alerts cannot return to draft/);
    await db.exec("UPDATE system_alerts SET status = 'retired' WHERE title = 'Old everyone'");
    expect((await row('Old everyone')).status).toBe('retired');
  });

  it('shipping a draft whose planned time already passed publishes immediately', async () => {
    await insertAlert('Stale plan', { status: 'draft', scheduledSql: "now() + interval '1 second'" });
    await root();
    await db.exec('ALTER TABLE system_alerts DISABLE TRIGGER guard_system_alert_update');
    await db.exec("UPDATE system_alerts SET scheduled_for = now() - interval '1 hour' WHERE title = 'Stale plan'");
    await db.exec('ALTER TABLE system_alerts ENABLE TRIGGER guard_system_alert_update');
    await db.exec("UPDATE system_alerts SET status = 'published' WHERE title = 'Stale plan'");
    const r = await db.query<{ recent: boolean }>("SELECT published_at > now() - interval '1 minute' AS recent FROM system_alerts WHERE title = 'Stale plan'");
    expect(r.rows[0].recent).toBe(true);
    expect(await sees(crew, 'Stale plan')).toBe(true);
  });
});

describe('0170 undo', () => {
  it('restores the exact 0168 rules and drops the new columns and helpers', async () => {
    await root();
    await db.exec(undo);
    const cols = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'system_alerts' AND column_name IN ('min_role','scheduled_for')");
    expect(cols.rows.length).toBe(0);
    const fns = await db.query("SELECT 1 FROM pg_proc WHERE proname IN ('_system_alert_in_role_scope','_system_alert_is_live')");
    expect(fns.rows.length).toBe(0);
    const pol = await db.query<{ qual: string }>("SELECT qual FROM pg_policies WHERE tablename = 'system_alerts' AND policyname = 'system_alerts_read'");
    expect(pol.rows[0].qual).toMatch(/_system_alert_in_location_scope/);
    expect(pol.rows[0].qual).not.toMatch(/min_role|scheduled/);
    // 0168 behavior: location scope still applies, roles no longer do.
    expect(await sees(crew, 'Managers note')).toBe(true);
    expect(await sees(haywardCrew, 'Old geo')).toBe(false);
    expect(await sees(crew, 'Old geo')).toBe(true);
    await expect(db.exec("UPDATE system_alerts SET status = 'draft' WHERE title = 'Managers note'")).rejects.toThrow(/Published alerts cannot return to draft/);
  });
});
