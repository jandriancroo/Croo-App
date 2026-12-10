// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// Rules (Jordan, 2026-12-09): temporary availability blocks are read/written by the person themself,
// or by a manager/admin who passes has_location_access for one of that person's stores. has_role alone
// is never enough (not org-scoped). No anon access. No overlaps per person; end on or after start.
const ORG_A = '0a000000-0000-0000-0000-000000000001';
const ORG_B = '0b000000-0000-0000-0000-000000000001';
const A1 = '1a000000-0000-0000-0000-000000000001';
const A2 = '1a000000-0000-0000-0000-000000000002';
const B1 = '1b000000-0000-0000-0000-000000000001';
const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const EMP_A = id(1), COWORKER_A = id(2), EMP_B = id(3), MGR_A = id(4), MGR_A2 = id(5), ADMIN_A = id(6),
  ORG_ADMIN_A = id(7), MGR_B = id(8), ADMIN_NO_STORE = id(9), SUPER = id(10), SHIFT_MGR_A = id(11);
let db: PGlite;
const LEGACY_USER = id(12);
const LEGACY_ID = '99999999-9999-9999-9999-999999999999';
const WINDOWS_MIGRATION = 'drizzle/migrations/0139_temporary_availability_block_windows.sql';
let legacyBefore = '';

async function as(user: string | null) {
  if (user === null) {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false); SET ROLE anon;`);
  } else {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '{"sub":"${user}","role":"authenticated"}', false); SET ROLE authenticated;`);
  }
}
async function insert(user: string, name: string, start: string, end: string) {
  const r = await db.query<{ id: string }>(
    `INSERT INTO temporary_availability_blocks(user_id, name, start_date, end_date) VALUES ($1, $2, $3, $4) RETURNING id`,
    [user, name, start, end]);
  return r.rows[0].id;
}
async function visibleCount(owner: string) {
  return (await db.query<{ n: number }>(`SELECT count(*)::int n FROM temporary_availability_blocks WHERE user_id = $1`, [owner])).rows[0].n;
}
async function seedAs(owner: string, name: string, start: string, end: string) {
  await db.exec('RESET ROLE');
  const r = await db.query<{ id: string }>(
    `INSERT INTO temporary_availability_blocks(user_id, name, start_date, end_date) VALUES ($1,$2,$3,$4) RETURNING id`, [owner, name, start, end]);
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite();
  // Helpers below are copies of the live definitions (has_role 20260804175041, has_location_access
  // 20251204075652) so the policies are tested against the real scoping, not a simplified stub.
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    GRANT USAGE ON SCHEMA public TO authenticated, anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    CREATE TYPE app_role AS ENUM ('team_member','shift_manager_in_training','shift_manager','manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin','scheduling_manager');
    CREATE TABLE profiles(id uuid PRIMARY KEY, full_name text);
    CREATE TABLE locations(id uuid PRIMARY KEY, organization_id uuid);
    CREATE TABLE user_roles(user_id uuid, role app_role);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE organization_members(user_id uuid, organization_id uuid, org_role text);
    ALTER TABLE user_locations ENABLE ROW LEVEL SECURITY; -- callers can't read it; the predicate must not depend on that
    CREATE FUNCTION is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
    CREATE FUNCTION has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND (
        role = _role OR role = 'super_admin'
        OR (role = 'org_admin' AND _role IN ('admin','general_manager','shift_manager','manager','shift_manager_in_training'))
        OR (role = 'admin' AND _role IN ('general_manager','shift_manager','manager','shift_manager_in_training'))
        OR (role = 'shift_manager' AND _role = 'shift_manager_in_training')
        OR (role = 'shift_manager_in_training' AND _role = 'shift_manager'))) $$;
    CREATE FUNCTION has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT is_super_admin(_user_id)
        OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = _user_id AND location_id = _location_id)
        OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id = l.organization_id
                    WHERE l.id = _location_id AND om.user_id = _user_id AND om.org_role = 'admin') $$;
    INSERT INTO locations VALUES ('${A1}','${ORG_A}'),('${A2}','${ORG_A}'),('${B1}','${ORG_B}');
    INSERT INTO profiles(id) SELECT ('00000000-0000-0000-0000-0000000000' || lpad(g::text, 2, '0'))::uuid FROM generate_series(1, 12) g;
    INSERT INTO user_roles VALUES ('${EMP_A}','team_member'),('${COWORKER_A}','team_member'),('${EMP_B}','team_member'),
      ('${MGR_A}','manager'),('${MGR_A2}','manager'),('${ADMIN_A}','admin'),('${ORG_ADMIN_A}','org_admin'),('${MGR_B}','manager'),
      ('${ADMIN_NO_STORE}','admin'),('${SUPER}','super_admin'),('${SHIFT_MGR_A}','shift_manager');
    INSERT INTO user_locations VALUES ('${EMP_A}','${A1}'),('${COWORKER_A}','${A1}'),('${EMP_B}','${B1}'),('${MGR_A}','${A1}'),
      ('${MGR_A2}','${A2}'),('${ADMIN_A}','${A1}'),('${MGR_B}','${B1}'),('${SHIFT_MGR_A}','${A1}');
    INSERT INTO organization_members VALUES ('${ORG_ADMIN_A}','${ORG_A}','admin');
  `);
  await db.exec(readFileSync('drizzle/migrations/0138_temporary_availability_blocks.sql', 'utf8'));
  // Re-running must be safe (idempotent migration).
  await db.exec(readFileSync('drizzle/migrations/0138_temporary_availability_blocks.sql', 'utf8'));
  // A block saved BEFORE 0139 (like the live "Spring Break"): 0139 must leave it exactly as it was.
  await db.exec(`INSERT INTO temporary_availability_blocks(id, user_id, name, start_date, end_date)
    VALUES ('${LEGACY_ID}', '${LEGACY_USER}', 'Spring Break', '2027-03-15', '2027-03-19')`);
  legacyBefore = JSON.stringify((await db.query(`SELECT * FROM temporary_availability_blocks WHERE id='${LEGACY_ID}'`)).rows[0]);
  await db.exec(readFileSync(WINDOWS_MIGRATION, 'utf8'));
  await db.exec(readFileSync(WINDOWS_MIGRATION, 'utf8')); // idempotent
}, 30000);

beforeEach(async () => { await db.exec("RESET ROLE; DELETE FROM temporary_availability_blocks WHERE id <> '" + LEGACY_ID + "';"); });
afterAll(async () => { await db?.close(); });

describe('temporary availability: validation (server side)', () => {
  it('stores full dates and a trimmed name; stamps created_by/updated_by from the caller', async () => {
    await as(EMP_A);
    const b = await insert(EMP_A, '  Spring Break  ', '2027-03-15', '2027-03-19');
    const row = (await db.query<any>(`SELECT name, start_date::text s, end_date::text e, created_by, updated_by FROM temporary_availability_blocks WHERE id=$1`, [b])).rows[0];
    expect(row).toEqual({ name: 'Spring Break', s: '2027-03-15', e: '2027-03-19', created_by: EMP_A, updated_by: EMP_A });
  });
  it('one-day block (end = start) is allowed; end before start is refused', async () => {
    await as(EMP_A);
    await insert(EMP_A, 'Wedding', '2027-06-05', '2027-06-05');
    await expect(insert(EMP_A, 'Backwards', '2027-07-10', '2027-07-09')).rejects.toMatchObject({ code: '23514' });
  });
  it('blank or over-60-character names are refused', async () => {
    await as(EMP_A);
    await expect(insert(EMP_A, '   ', '2027-01-04', '2027-01-05')).rejects.toMatchObject({ code: '23514' });
    await expect(insert(EMP_A, 'x'.repeat(61), '2027-01-04', '2027-01-05')).rejects.toMatchObject({ code: '23514' });
  });
  it('implausible years (typos like 0027) are refused', async () => {
    await as(EMP_A);
    await expect(insert(EMP_A, 'Typo', '0027-03-15', '2027-03-19')).rejects.toMatchObject({ code: '23514' });
  });
  it('a block cannot be moved to another person; created_by cannot be rewritten', async () => {
    await as(MGR_A);
    const b = await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await expect(db.query(`UPDATE temporary_availability_blocks SET user_id=$1 WHERE id=$2`, [COWORKER_A, b])).rejects.toMatchObject({ code: '42501' });
    await as(EMP_A);
    await db.query(`UPDATE temporary_availability_blocks SET name='Spring', created_by=$1 WHERE id=$2`, [EMP_A, b]);
    await db.exec('RESET ROLE');
    expect((await db.query<any>(`SELECT name, created_by, updated_by FROM temporary_availability_blocks WHERE id=$1`, [b])).rows[0])
      .toEqual({ name: 'Spring', created_by: MGR_A, updated_by: EMP_A });
  });
});

describe('temporary availability: no overlaps for the same person', () => {
  it('refuses an overlapping insert with 23P01 and names the clashing block', async () => {
    await as(EMP_A);
    await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await expect(insert(EMP_A, 'Trip', '2027-03-19', '2027-03-25')).rejects.toMatchObject({ code: '23P01', message: expect.stringContaining('Spring Break') });
    await expect(insert(EMP_A, 'Inside', '2027-03-16', '2027-03-17')).rejects.toMatchObject({ code: '23P01' });
    await expect(insert(EMP_A, 'Around', '2027-03-01', '2027-03-31')).rejects.toMatchObject({ code: '23P01' });
  });
  it('back-to-back blocks (next starts the day after) are fine', async () => {
    await as(EMP_A);
    await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await insert(EMP_A, 'Trip', '2027-03-20', '2027-03-25');
    await insert(EMP_A, 'Before', '2027-03-10', '2027-03-14');
    expect(await visibleCount(EMP_A)).toBe(3);
  });
  it('same dates as a block next year do not clash (dates carry the year)', async () => {
    await as(EMP_A);
    await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await insert(EMP_A, 'Spring Break', '2028-03-15', '2028-03-19');
    expect(await visibleCount(EMP_A)).toBe(2);
  });
  it('refuses an edit that creates an overlap, but lets a block be edited over its own dates', async () => {
    await as(EMP_A);
    const a = await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    const b = await insert(EMP_A, 'Summer Break', '2027-06-14', '2027-08-20');
    await expect(db.query(`UPDATE temporary_availability_blocks SET end_date='2027-06-20' WHERE id=$1`, [a])).rejects.toMatchObject({ code: '23P01' });
    await db.query(`UPDATE temporary_availability_blocks SET start_date='2027-06-10', end_date='2027-08-25' WHERE id=$1`, [b]);
  });
  it('different people may have the same dates', async () => {
    await as(MGR_A);
    await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await insert(COWORKER_A, 'Spring Break', '2027-03-15', '2027-03-19');
  });
  it('the overlap check sees rows the caller could not read (definer), e.g. a block saved by someone else', async () => {
    await seedAs(EMP_A, 'Saved by HQ', '2027-03-15', '2027-03-19');
    await as(MGR_A);
    await expect(insert(EMP_A, 'Clash', '2027-03-18', '2027-03-20')).rejects.toMatchObject({ code: '23P01' });
  });
});

describe('temporary availability: permissions (RLS)', () => {
  it('the person can read, add, edit and delete their own blocks', async () => {
    await as(EMP_A);
    const b = await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    expect(await visibleCount(EMP_A)).toBe(1);
    expect((await db.query(`UPDATE temporary_availability_blocks SET name='Spring' WHERE id=$1`, [b])).affectedRows).toBe(1);
    expect((await db.query(`DELETE FROM temporary_availability_blocks WHERE id=$1`, [b])).affectedRows).toBe(1);
  });
  it('a coworker (team member, same store) cannot see or touch someone else’s blocks', async () => {
    const b = await seedAs(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await as(COWORKER_A);
    expect(await visibleCount(EMP_A)).toBe(0);
    await expect(insert(EMP_A, 'Fake', '2027-05-01', '2027-05-02')).rejects.toMatchObject({ code: '42501' });
    expect((await db.query(`UPDATE temporary_availability_blocks SET name='x' WHERE id=$1`, [b])).affectedRows).toBe(0);
    expect((await db.query(`DELETE FROM temporary_availability_blocks WHERE id=$1`, [b])).affectedRows).toBe(0);
  });
  it.each([
    ['manager at the same store', MGR_A],
    ['admin at the same store', ADMIN_A],
    ['org admin of the store’s organization', ORG_ADMIN_A],
    ['super admin', SUPER],
  ])('%s can read, add, edit and delete', async (_label, actor) => {
    await seedAs(EMP_A, 'Existing', '2027-01-04', '2027-01-08');
    await as(actor);
    expect(await visibleCount(EMP_A)).toBe(1);
    const b = await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    expect((await db.query(`UPDATE temporary_availability_blocks SET name='Spring' WHERE id=$1`, [b])).affectedRows).toBe(1);
    expect((await db.query(`DELETE FROM temporary_availability_blocks WHERE id=$1`, [b])).affectedRows).toBe(1);
  });
  it.each([
    ['manager in another organization (cross-org)', MGR_B],
    ['org admin of another organization (cross-org)', ORG_ADMIN_A, EMP_B],
    ['admin role with no store access (has_role alone)', ADMIN_NO_STORE],
    ['manager at a different store of the same org', MGR_A2],
    ['shift manager at the same store (below manager, same as time-off edits)', SHIFT_MGR_A],
  ])('%s is denied read, add, edit and delete', async (_label, actor, target = EMP_A) => {
    const b = await seedAs(target, 'Existing', '2027-01-04', '2027-01-08');
    await as(actor);
    expect(await visibleCount(target)).toBe(0);
    await expect(insert(target, 'Fake', '2027-05-01', '2027-05-02')).rejects.toMatchObject({ code: '42501' });
    expect((await db.query(`UPDATE temporary_availability_blocks SET name='Hacked' WHERE id=$1`, [b])).affectedRows).toBe(0);
    expect((await db.query(`DELETE FROM temporary_availability_blocks WHERE id=$1`, [b])).affectedRows).toBe(0);
    await db.exec('RESET ROLE');
    expect((await db.query<any>(`SELECT name FROM temporary_availability_blocks WHERE id=$1`, [b])).rows[0]).toEqual({ name: 'Existing' });
  });
  it('cross-org manager cannot re-point their own employee’s block onto someone outside their org', async () => {
    await as(MGR_B);
    const b = await insert(EMP_B, 'Spring Break', '2027-03-15', '2027-03-19');
    await expect(db.query(`UPDATE temporary_availability_blocks SET user_id=$1 WHERE id=$2`, [EMP_A, b])).rejects.toBeTruthy();
  });
  it('can_manage_temporary_availability answers only for the caller', async () => {
    await as(MGR_B);
    expect((await db.query<any>(`SELECT can_manage_temporary_availability($1) ok`, [EMP_A])).rows[0].ok).toBe(false);
    expect((await db.query<any>(`SELECT can_manage_temporary_availability($1) ok`, [EMP_B])).rows[0].ok).toBe(true);
  });
  it('anon has no access at all (no grants, no policies)', async () => {
    await seedAs(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await as(null);
    await expect(db.query(`SELECT * FROM temporary_availability_blocks`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`INSERT INTO temporary_availability_blocks(user_id,name,start_date,end_date) VALUES ($1,'x','2027-05-01','2027-05-02')`, [EMP_A])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT can_manage_temporary_availability($1)`, [EMP_A])).rejects.toMatchObject({ code: '42501' });
    await db.exec('RESET ROLE');
    const policies = (await db.query<{ roles: string }>(`SELECT roles::text FROM pg_policies WHERE tablename='temporary_availability_blocks'`)).rows;
    expect(policies).toHaveLength(4);
    for (const p of policies) expect(p.roles).toBe('{authenticated}');
  });
  it('the guard trigger function is not callable by clients', async () => {
    await db.exec('RESET ROLE');
    const r = (await db.query<{ a: boolean; b: boolean }>(`SELECT has_function_privilege('authenticated','_temporary_availability_blocks_guard()','EXECUTE') a, has_function_privilege('anon','_temporary_availability_blocks_guard()','EXECUTE') b`)).rows[0];
    expect(r).toEqual({ a: false, b: false });
  });
});

// ---- 0139: optional per-weekday windows ------------------------------------------------------------
// 2027-03-15 is a Monday, so 03-15..03-21 is Mon..Sun.
const day = (blocks: Array<[string, string]> = [], available = true) => ({ available, blocks: blocks.map(([start, end]) => ({ start, end })) });
const windows = (spec: Record<string, any>) => spec;
async function insertW(user: string, name: string, start: string, end: string, w: unknown) {
  const r = await db.query<{ id: string }>(
    `INSERT INTO temporary_availability_blocks(user_id, name, start_date, end_date, weekly_windows) VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING id`,
    [user, name, start, end, w === null ? null : JSON.stringify(w)]);
  return r.rows[0].id;
}

describe('temporary availability 0139: existing blocks keep working as full days', () => {
  it('a block saved before 0139 is untouched, with NULL windows', async () => {
    await db.exec('RESET ROLE');
    const row = (await db.query(`SELECT * FROM temporary_availability_blocks WHERE id='${LEGACY_ID}'`)).rows[0] as any;
    const { weekly_windows, ...rest } = row;
    expect(weekly_windows).toBeNull();
    expect(JSON.stringify(rest)).toBe(legacyBefore); // every pre-existing column byte-for-byte unchanged
  });
  it('a full-day block (NULL windows) still refuses any overlapping block, partial or full', async () => {
    await as(LEGACY_USER);
    await expect(insertW(LEGACY_USER, 'Partial', '2027-03-17', '2027-03-18', windows({ wednesday: day([['09:00', '10:00']]) }))).rejects.toMatchObject({ code: '23P01', message: expect.stringContaining('Spring Break') });
    await expect(insert(LEGACY_USER, 'Full', '2027-03-19', '2027-03-25')).rejects.toMatchObject({ code: '23P01' });
  });
  it('the 0139 SQL is idempotent and the old date-only rules still hold', async () => {
    await as(EMP_A);
    await insert(EMP_A, 'Spring Break', '2027-03-15', '2027-03-19');
    await expect(insert(EMP_A, 'Trip', '2027-03-19', '2027-03-25')).rejects.toMatchObject({ code: '23P01' });
    await insert(EMP_A, 'Next', '2027-03-20', '2027-03-25');
  });
});

describe('temporary availability 0139: windows and overlaps', () => {
  const monAm = windows({ monday: day([['08:00', '12:00']]) });
  it('same dates, same weekday, NON-intersecting times are allowed', async () => {
    await as(EMP_A);
    await insertW(EMP_A, 'Morning classes', '2027-03-15', '2027-03-19', monAm);
    await insertW(EMP_A, 'Evening class', '2027-03-15', '2027-03-19', windows({ monday: day([['17:00', '21:00']]) }));
    // touching but not overlapping (12:00 end, 12:00 start)
    await insertW(EMP_A, 'Noon', '2027-03-15', '2027-03-19', windows({ monday: day([['12:00', '13:00']]) }));
    expect(await visibleCount(EMP_A)).toBe(3);
  });
  it('same weekday with INTERSECTING times is refused and names the clashing block', async () => {
    await as(EMP_A);
    await insertW(EMP_A, 'Morning classes', '2027-03-15', '2027-03-19', monAm);
    await expect(insertW(EMP_A, 'Overlap', '2027-03-15', '2027-03-22', windows({ monday: day([['11:00', '14:00']]) })))
      .rejects.toMatchObject({ code: '23P01', message: expect.stringContaining('Morning classes') });
  });
  it('a full-day block conflicts with a partial block it overlaps (either order)', async () => {
    await as(EMP_A);
    await insertW(EMP_A, 'Partial', '2027-03-15', '2027-03-19', monAm);
    await expect(insert(EMP_A, 'Full', '2027-03-18', '2027-03-25')).rejects.toMatchObject({ code: '23P01' }); // dates overlap Thu-Fri: full day conflicts with anything it overlaps
    await expect(insertW(EMP_A, 'Whole Monday', '2027-03-15', '2027-03-15', windows({ monday: day([], false) }))).rejects.toMatchObject({ code: '23P01' });
    await db.exec('RESET ROLE; DELETE FROM temporary_availability_blocks WHERE user_id = \'' + EMP_A + '\'');
    await as(EMP_A);
    await insert(EMP_A, 'Full', '2027-03-15', '2027-03-19');
    await expect(insertW(EMP_A, 'Partial', '2027-03-17', '2027-03-24', monAm)).rejects.toMatchObject({ code: '23P01' });
  });
  it('different weekdays on the same dates are allowed', async () => {
    await as(EMP_A);
    await insertW(EMP_A, 'Monday class', '2027-03-15', '2027-03-26', monAm);
    await insertW(EMP_A, 'Tuesday class', '2027-03-15', '2027-03-26', windows({ tuesday: day([['08:00', '12:00']]) }));
    await insertW(EMP_A, 'Wednesday off', '2027-03-15', '2027-03-26', windows({ wednesday: day([], false) }));
    expect(await visibleCount(EMP_A)).toBe(3);
  });
  it('only weekdays that occur inside the shared dates count', async () => {
    await as(EMP_A);
    // A covers Mon..Wed with a Monday window; B starts Tue, so the shared dates (Tue..Wed) never include a Monday.
    await insertW(EMP_A, 'A', '2027-03-15', '2027-03-17', monAm);
    await insertW(EMP_A, 'B', '2027-03-16', '2027-03-19', monAm);
    // Shared dates that do include a Monday (Mar 15) do clash.
    await expect(insertW(EMP_A, 'C', '2027-03-12', '2027-03-16', monAm)).rejects.toMatchObject({ code: '23P01' });
  });
  it('editing a block checks the new windows, and a block never clashes with itself', async () => {
    await as(EMP_A);
    const a = await insertW(EMP_A, 'Morning', '2027-03-15', '2027-03-19', monAm);
    await insertW(EMP_A, 'Evening', '2027-03-15', '2027-03-19', windows({ monday: day([['17:00', '21:00']]) }));
    await db.query(`UPDATE temporary_availability_blocks SET weekly_windows=$1::jsonb WHERE id=$2`, [JSON.stringify(windows({ monday: day([['06:00', '13:00']]) })), a]);
    await expect(db.query(`UPDATE temporary_availability_blocks SET weekly_windows=$1::jsonb WHERE id=$2`, [JSON.stringify(windows({ monday: day([['06:00', '18:00']]) })), a])).rejects.toMatchObject({ code: '23P01' });
    await expect(db.query(`UPDATE temporary_availability_blocks SET weekly_windows=NULL WHERE id=$1`, [a])).rejects.toMatchObject({ code: '23P01' });
  });
  it('windows that restrict nothing are stored as NULL (full days); times are cleaned and sorted', async () => {
    await as(EMP_A);
    const none = await insertW(EMP_A, 'Nothing', '2027-04-05', '2027-04-09', windows({ monday: day() }));
    const sorted = await insertW(EMP_A, 'Sorted', '2027-05-03', '2027-05-07', windows({ friday: { available: true, blocks: [{ start: '15:00:00', end: '16:00' }, { start: '08:00', end: '09:30' }] } }));
    await db.exec('RESET ROLE');
    expect((await db.query<any>(`SELECT weekly_windows FROM temporary_availability_blocks WHERE id=$1`, [none])).rows[0].weekly_windows).toBeNull();
    const w = (await db.query<any>(`SELECT weekly_windows FROM temporary_availability_blocks WHERE id=$1`, [sorted])).rows[0].weekly_windows;
    expect(w.friday.blocks).toEqual([{ start: '08:00', end: '09:30' }, { start: '15:00', end: '16:00' }]);
    expect(w.monday).toEqual({ available: true, blocks: [] });
  });
  it.each([
    ['not an object', [1, 2]],
    ['unknown weekday', { funday: day([['08:00', '09:00']]) }],
    ['end before start', { monday: day([['10:00', '09:00']]) }],
    ['zero length', { monday: day([['10:00', '10:00']]) }],
    ['missing time', { monday: { available: true, blocks: [{ start: '10:00' }] } }],
    ['bad time text', { monday: day([['9am', '10:00']]) }],
    ['available not boolean', { monday: { available: 'no', blocks: [] } }],
  ])('refuses malformed windows: %s', async (_label, bad) => {
    await as(EMP_A);
    await expect(insertW(EMP_A, 'Bad', '2027-03-15', '2027-03-19', bad)).rejects.toMatchObject({ code: '23514' });
  });
  it('windows follow the same permissions: coworker denied, manager at the store allowed; overlap errors only name that person’s own blocks', async () => {
    await as(MGR_A);
    await insertW(EMP_A, 'Monday class', '2027-03-15', '2027-03-19', monAm);
    await insertW(COWORKER_A, 'Other person same time', '2027-03-15', '2027-03-19', monAm); // different person: fine
    await as(COWORKER_A);
    await expect(insertW(EMP_A, 'Fake', '2027-04-05', '2027-04-06', monAm)).rejects.toMatchObject({ code: '42501' });
    await as(MGR_A);
    await expect(insertW(EMP_A, 'Clash', '2027-03-15', '2027-03-16', monAm)).rejects.toMatchObject({ message: expect.stringContaining('Monday class') });
    try { await insertW(EMP_A, 'Clash', '2027-03-15', '2027-03-16', monAm); } catch (e: any) { expect(e.message).not.toContain('Other person'); }
  });
  it('the new helpers and guard are not callable by clients; the guard stays SECURITY DEFINER with a pinned search_path', async () => {
    await db.exec('RESET ROLE');
    for (const fn of ['_temporary_availability_blocks_guard()', '_temporary_availability_normalize_windows(jsonb)', '_temporary_availability_day_ranges(jsonb,text)']) {
      const r = (await db.query<{ a: boolean; b: boolean; c: boolean }>(
        `SELECT has_function_privilege('authenticated','${fn}','EXECUTE') a, has_function_privilege('anon','${fn}','EXECUTE') b, has_function_privilege('public','${fn}','EXECUTE') c`)).rows[0];
      expect(r).toEqual({ a: false, b: false, c: false });
    }
    const g = (await db.query<{ prosecdef: boolean; proconfig: string[] }>(`SELECT prosecdef, proconfig FROM pg_proc WHERE proname='_temporary_availability_blocks_guard'`)).rows[0];
    expect(g.prosecdef).toBe(true);
    expect(g.proconfig).toContain('search_path=public, pg_temp');
    for (const n of ['_temporary_availability_normalize_windows', '_temporary_availability_day_ranges']) {
      const h = (await db.query<{ proconfig: string[] }>(`SELECT proconfig FROM pg_proc WHERE proname='${n}'`)).rows[0];
      expect(h.proconfig).toContain('search_path=public, pg_temp');
    }
  });
  it('policies and table grants are unchanged (4 policies, authenticated only, anon nothing)', async () => {
    await db.exec('RESET ROLE');
    const policies = (await db.query<{ roles: string }>(`SELECT roles::text FROM pg_policies WHERE tablename='temporary_availability_blocks'`)).rows;
    expect(policies).toHaveLength(4);
    for (const p of policies) expect(p.roles).toBe('{authenticated}');
    expect((await db.query<any>(`SELECT has_table_privilege('anon','temporary_availability_blocks','SELECT') a`)).rows[0].a).toBe(false);
  });
});
