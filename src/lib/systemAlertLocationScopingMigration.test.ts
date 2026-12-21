// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// PGlite tests for 0168 system alert location scoping.
// Base schema = the live 0064 + 0065 + 0066 system alert migrations, with the live helper definitions.

const u = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const L = (n: number) => '10000000-0000-0000-0000-' + String(n).padStart(12, '0');
const georgetown = L(1), hemet = L(2), hayward = L(3), sewell = L(4);
const superAdmin = u(1);
const crewGeo = u(2);     // Georgetown
const crewHayward = u(3); // Hayward (not scoped)
const crewMulti = u(4);   // Hayward + Sewell
const noStore = u(5);     // no user_locations

const read = (p: string) => readFileSync(p, 'utf8');
const migration = read('supabase/migrations/0168_system_alerts_location_scoping.sql');
const undo = read('SHARED_WORKSPACE/undo/0168_system_alerts_location_scoping.down.sql');

const BASE = [
  "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;",
  "GRANT USAGE ON SCHEMA auth TO authenticated, anon;",
  "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;",
  "CREATE TABLE user_roles(user_id uuid, role text);",
  "CREATE TABLE user_locations(user_id uuid, location_id uuid);",
  "CREATE TABLE locations(id uuid PRIMARY KEY, name text);",
  "GRANT SELECT ON user_locations, user_roles, locations TO authenticated;",
  "CREATE SCHEMA storage; CREATE TABLE storage.objects(id uuid, bucket_id text);",
  "CREATE FUNCTION public.has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$",
  "  SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role = 'super_admin' AND _minimum_role = 'super_admin') $$;",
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
async function nextTitle(id: string | null) {
  await asUser(id);
  const r = await db.query<{ title: string }>('SELECT title FROM get_next_system_alert()');
  await root();
  return r.rows[0]?.title ?? null;
}
const arr = (ids: string[]) => "'{" + ids.join(',') + "}'";

async function insertAlert(title: string, audience: string, status: string, locationIds: string[] | null, by = superAdmin) {
  await root();
  const scope = locationIds ? arr(locationIds) + '::uuid[]' : 'NULL';
  await db.query(
    "INSERT INTO system_alerts (title, audience, status, created_by, published_at, location_ids) VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'published' THEN now() END, " + scope + ")",
    [title, audience, status, by],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(read('drizzle/migrations/0064_reusable_system_alerts.sql'));
  await db.exec(read('drizzle/migrations/0065_system_alert_safe_defaults.sql'));
  await db.exec(read('drizzle/migrations/0066_system_alert_hero_media.sql'));
  // Pre-0168 rows: one published everyone alert and one draft.
  await db.exec(
    "INSERT INTO user_roles VALUES ('" + superAdmin + "', 'super_admin');" +
    "INSERT INTO locations VALUES ('" + georgetown + "', 'Georgetown'), ('" + hemet + "', 'Hemet'), ('" + hayward + "', 'Hayward'), ('" + sewell + "', 'Sewell');" +
    "INSERT INTO user_locations VALUES ('" + crewGeo + "', '" + georgetown + "'), ('" + crewHayward + "', '" + hayward + "'), ('" + crewMulti + "', '" + hayward + "'), ('" + crewMulti + "', '" + sewell + "');" +
    "INSERT INTO system_alerts (title, audience, status, created_by, published_at) VALUES ('Old everyone', 'all', 'published', '" + superAdmin + "', now() - interval '2 days');" +
    "INSERT INTO system_alerts (title, audience, status, created_by) VALUES ('Old draft', 'all', 'draft', '" + superAdmin + "');",
  );
  await db.exec(migration);
}, 60000);
afterAll(async () => { await db?.close(); });

describe('0168 system alert location scoping — migration contract', () => {
  it('adds a nullable uuid[] column; existing rows stay NULL (all locations)', async () => {
    const col = await db.query<{ data_type: string; is_nullable: string }>("SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'system_alerts' AND column_name = 'location_ids'");
    expect(col.rows[0]).toEqual({ data_type: 'ARRAY', is_nullable: 'YES' });
    const rows = await db.query<{ n: number }>('SELECT count(*)::int n FROM system_alerts WHERE location_ids IS NOT NULL');
    expect(rows.rows[0].n).toBe(0);
  });

  it('rejects an empty array and NULL elements', async () => {
    await expect(insertAlert('Empty scope', 'all', 'draft', [])).rejects.toThrow(/system_alert_location_ids_valid/);
    await expect(db.exec("INSERT INTO system_alerts (title, audience, created_by, location_ids) VALUES ('Null el', 'all', '" + superAdmin + "', ARRAY['" + hemet + "', NULL]::uuid[])")).rejects.toThrow(/system_alert_location_ids_valid/);
  });

  it("keeps 'Only me (test)' alerts unscoped", async () => {
    await expect(insertAlert('Test scoped', 'super_admin', 'draft', [hemet])).rejects.toThrow(/system_alert_test_audience_all_locations/);
  });

  it('locks location scope once published', async () => {
    await insertAlert('Lock me', 'all', 'published', [hemet]);
    await expect(db.exec("UPDATE system_alerts SET location_ids = NULL WHERE title = 'Lock me'")).rejects.toThrow(/Published alerts cannot be edited/);
    await db.exec("UPDATE system_alerts SET status = 'retired' WHERE title = 'Lock me'");
    await db.exec("DELETE FROM system_alerts WHERE title = 'Lock me'");
  });
});

describe('0168 system alert location scoping — who sees what', () => {
  beforeAll(async () => {
    await insertAlert('PIN Monday', 'all', 'published', [georgetown, hemet, sewell]);
    await insertAlert('Scoped draft', 'all', 'draft', [georgetown]);
    await insertAlert('Test only', 'super_admin', 'published', null);
  });

  it('existing unscoped everyone alert still reaches everyone', async () => {
    for (const who of [crewGeo, crewHayward, crewMulti, noStore]) expect(await visibleTitles(who)).toContain('Old everyone');
  });

  it('scoped alert reaches people assigned to a scoped store only', async () => {
    expect(await visibleTitles(crewGeo)).toContain('PIN Monday');
    expect(await visibleTitles(crewMulti)).toContain('PIN Monday'); // via Sewell
    expect(await visibleTitles(crewHayward)).not.toContain('PIN Monday');
    expect(await visibleTitles(noStore)).not.toContain('PIN Monday');
  });

  it('drafts never reach non-super-admins, even in scope', async () => {
    expect(await visibleTitles(crewGeo)).not.toContain('Scoped draft');
    expect(await visibleTitles(crewGeo)).not.toContain('Old draft');
  });

  it('super admin still sees every draft, published, scoped and test alert', async () => {
    const titles = await visibleTitles(superAdmin);
    for (const t of ['Old everyone', 'Old draft', 'PIN Monday', 'Scoped draft', 'Test only']) expect(titles).toContain(t);
  });

  it('Dash popup (get_next_system_alert) follows the same scope', async () => {
    expect(await nextTitle(crewGeo)).toBe('PIN Monday');
    expect(await nextTitle(crewHayward)).toBe('Old everyone');
    expect(await nextTitle(noStore)).toBe('Old everyone');
  });

  it('receipts: out-of-scope users cannot record a scoped alert; in-scope users can', async () => {
    await root();
    const id = (await db.query<{ id: string }>("SELECT id FROM system_alerts WHERE title = 'PIN Monday'")).rows[0].id;
    await asUser(crewHayward);
    await expect(db.query('INSERT INTO system_alert_receipts (alert_id, user_id) VALUES ($1, $2)', [id, crewHayward])).rejects.toThrow(/row-level security/);
    await asUser(crewGeo);
    await db.query('INSERT INTO system_alert_receipts (alert_id, user_id) VALUES ($1, $2)', [id, crewGeo]);
    await root();
    expect(await nextTitle(crewGeo)).toBe('Old everyone'); // already seen, moves on
  });

  it('anon / signed out gets nothing from the popup', async () => {
    expect(await nextTitle(null)).toBeNull();
  });
});

describe('0168 undo', () => {
  it('restores the old rules and drops the column', async () => {
    await root();
    await db.exec(undo);
    const col = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'system_alerts' AND column_name = 'location_ids'");
    expect(col.rows.length).toBe(0);
    const pol = await db.query<{ qual: string }>("SELECT qual FROM pg_policies WHERE tablename = 'system_alerts' AND policyname = 'system_alerts_read'");
    expect(pol.rows[0].qual).not.toMatch(/location/);
    // previously scoped alert is now visible to everyone again
    expect(await visibleTitles(crewHayward)).toContain('PIN Monday');
    expect(await visibleTitles(crewHayward)).not.toContain('Scoped draft');
  });
});
