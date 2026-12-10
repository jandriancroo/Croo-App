// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

// Migration 0139: optional profiles.gender, sensitive. Client roles cannot read or write the column
// directly; get_profile_gender / set_profile_gender allow self, super admin, or manager-or-higher
// who shares one of the person's stores (location-scoped).
const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const SUPER = U(1), MGR_A = U(2), MGR_B = U(3), COWORKER = U(4), TARGET = U(5), ADMIN_B = U(6);
const ORG = U(100), STORE_A = U(200), STORE_B = U(201);

const db = new PGlite();

async function as(user: string | null, fn: () => Promise<any>) {
  await db.exec(`RESET ROLE; SET test.uid='${user ?? ''}'; SET ROLE authenticated;`);
  try { return await fn(); } finally { await db.exec('RESET ROLE;'); }
}

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE organization_members(organization_id uuid, user_id uuid, org_role text);
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text, nickname text);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE FUNCTION is_super_admin(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 = '${SUPER}'::uuid $$;
    -- Same shape as the live helpers: manager-or-higher list, and location access = super admin,
    -- assigned to the store, or org admin of the store's org.
    CREATE FUNCTION has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = _user_id AND ur.role = ANY(
        CASE _minimum_role WHEN 'manager' THEN ARRAY['manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin'] ELSE ARRAY[]::text[] END)) $$;
    CREATE FUNCTION has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT is_super_admin(_user_id)
        OR EXISTS (SELECT 1 FROM user_locations WHERE user_id = _user_id AND location_id = _location_id)
        OR EXISTS (SELECT 1 FROM locations l JOIN organization_members om ON om.organization_id = l.organization_id
                   WHERE l.id = _location_id AND om.user_id = _user_id AND om.org_role = 'admin') $$;
    GRANT USAGE ON SCHEMA public TO authenticated, anon;
    -- Mirror production: profiles SELECT is column-level (table-level SELECT revoked 2026-09-26).
    GRANT SELECT (id, full_name, nickname), INSERT, UPDATE ON profiles TO authenticated;
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Users can view own profile" ON profiles FOR SELECT TO authenticated USING (auth.uid() = id);
    CREATE POLICY "Users can view coworker profiles" ON profiles FOR SELECT TO authenticated USING (
      EXISTS (SELECT 1 FROM user_locations a JOIN user_locations b ON a.location_id = b.location_id
              WHERE a.user_id = auth.uid() AND b.user_id = profiles.id));
    CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
    GRANT SELECT ON user_locations TO authenticated;
    INSERT INTO locations VALUES ('${STORE_A}', '${ORG}'), ('${STORE_B}', '${ORG}');
    INSERT INTO profiles(id, full_name, nickname) VALUES
      ('${SUPER}','Super',NULL),('${MGR_A}','Manager A',NULL),('${MGR_B}','Manager B',NULL),
      ('${COWORKER}','Coworker',NULL),('${TARGET}','Target',NULL),('${ADMIN_B}','Admin B',NULL);
    INSERT INTO user_locations VALUES ('${MGR_A}','${STORE_A}'),('${COWORKER}','${STORE_A}'),('${TARGET}','${STORE_A}'),
      ('${MGR_B}','${STORE_B}'),('${ADMIN_B}','${STORE_B}');
    INSERT INTO user_roles VALUES ('${SUPER}','super_admin'),('${MGR_A}','manager'),('${MGR_B}','manager'),
      ('${COWORKER}','team_member'),('${TARGET}','team_member'),('${ADMIN_B}','admin');
  `);
  await db.exec(readFileSync('drizzle/migrations/0139_profile_gender.sql', 'utf8'));
});

describe('0139 profile gender', () => {
  it('adds a nullable column with a check constraint; existing columns untouched', async () => {
    const cols = (await db.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name='profiles' ORDER BY column_name`)).rows;
    expect(cols.map((c) => c.column_name)).toEqual(['full_name', 'gender', 'id', 'nickname']);
    expect(cols.find((c) => c.column_name === 'gender')?.is_nullable).toBe('YES');
    await expect(db.exec(`UPDATE profiles SET gender='other' WHERE id='${TARGET}'`)).rejects.toThrow(/profiles_gender_chk/);
    for (const v of ['male', 'female', 'prefer_not_to_say']) {
      await db.exec(`UPDATE profiles SET gender='${v}' WHERE id='${TARGET}'`);
    }
    await db.exec(`UPDATE profiles SET gender=NULL WHERE id='${TARGET}'`);
  });

  it('coworker cannot read gender directly (no column SELECT), but can still read nickname', async () => {
    await db.exec(`UPDATE profiles SET gender='female', nickname='T' WHERE id='${TARGET}'`);
    await expect(as(COWORKER, () => db.query(`SELECT gender FROM profiles WHERE id='${TARGET}'`))).rejects.toThrow(/permission denied/i);
    const nick = await as(COWORKER, () => db.query(`SELECT nickname FROM profiles WHERE id='${TARGET}'`));
    expect(nick.rows[0]).toEqual({ nickname: 'T' });
    const priv = (await db.query<{ a: boolean; s: boolean }>(
      `SELECT has_column_privilege('authenticated','profiles','gender','SELECT') a,
              has_column_privilege('authenticated','profiles','nickname','SELECT') s`)).rows[0];
    expect(priv).toEqual({ a: false, s: true });
  });

  it('coworker cannot read gender through the RPC, and cannot write it directly', async () => {
    await expect(as(COWORKER, () => db.query(`SELECT get_profile_gender('${TARGET}') g`))).rejects.toThrow(/not allowed/);
    await expect(as(COWORKER, () => db.query(`SELECT set_profile_gender('${TARGET}', 'male') g`))).rejects.toThrow(/not allowed/);
    await expect(as(COWORKER, () => db.query(`UPDATE profiles SET gender='male' WHERE id='${COWORKER}'`))).rejects.toThrow(/permission denied/i);
  });

  it('self, same-store manager and super admin can read and write; other-store manager/admin cannot', async () => {
    await as(TARGET, () => db.query(`SELECT set_profile_gender('${TARGET}', 'female')`));
    expect((await as(TARGET, () => db.query<{ g: string }>(`SELECT get_profile_gender('${TARGET}') g`))).rows[0].g).toBe('female');
    await as(MGR_A, () => db.query(`SELECT set_profile_gender('${TARGET}', 'prefer_not_to_say')`));
    expect((await as(MGR_A, () => db.query<{ g: string }>(`SELECT get_profile_gender('${TARGET}') g`))).rows[0].g).toBe('prefer_not_to_say');
    expect((await as(SUPER, () => db.query<{ g: string }>(`SELECT get_profile_gender('${TARGET}') g`))).rows[0].g).toBe('prefer_not_to_say');
    await expect(as(MGR_B, () => db.query(`SELECT get_profile_gender('${TARGET}') g`))).rejects.toThrow(/not allowed/);
    await expect(as(ADMIN_B, () => db.query(`SELECT set_profile_gender('${TARGET}', 'male') g`))).rejects.toThrow(/not allowed/);
  });

  it('self cannot write the column directly either (RPC only), and invalid values are refused', async () => {
    await expect(as(TARGET, () => db.query(`UPDATE profiles SET gender='male' WHERE id='${TARGET}'`))).rejects.toThrow(/set gender through set_profile_gender/);
    await expect(as(TARGET, () => db.query(`SELECT set_profile_gender('${TARGET}', 'nonbinary')`))).rejects.toThrow(/invalid gender/);
    await as(TARGET, () => db.query(`SELECT set_profile_gender('${TARGET}', NULL)`));
    expect((await as(TARGET, () => db.query<{ g: string | null }>(`SELECT get_profile_gender('${TARGET}') g`))).rows[0].g).toBeNull();
  });

  it('name/nickname updates by clients are unaffected by the gender guard', async () => {
    await as(TARGET, () => db.query(`UPDATE profiles SET full_name='Target Renamed', nickname='Tee' WHERE id='${TARGET}'`));
    const r = await as(TARGET, () => db.query(`SELECT full_name, nickname FROM profiles WHERE id='${TARGET}'`));
    expect(r.rows[0]).toEqual({ full_name: 'Target Renamed', nickname: 'Tee' });
  });
});
