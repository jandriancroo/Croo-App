// @vitest-environment node
// PGlite tests for 0159: cross_location_shift_flags also returns paid_hours under the OTHER store's meal rules (Ryan, Dec 15 2026).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const sql = readFileSync('drizzle/migrations/0158_cross_location_shift_flags.sql', 'utf8');
const sql159 = readFileSync('drizzle/migrations/0159_cross_location_shift_flags_paid_hours.sql', 'utf8');
const undo159 = readFileSync('SHARED_WORKSPACE/undo/0159_cross_location_shift_flags_paid_hours.down.sql', 'utf8');
const paidFn = readFileSync('drizzle/migrations/0026_labor_week_pay_all_rules_body.sql', 'utf8');
const paidFnSql = paidFn.slice(paidFn.indexOf('CREATE OR REPLACE FUNCTION public.scheduled_paid_hours'), paidFn.indexOf('REVOKE EXECUTE ON FUNCTION public.scheduled_paid_hours'));

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ORG1 = id(1), ORG2 = id(2);
const A = id(11), A2 = id(12), B = id(13); // A, A2 = org 1; B = org 2
const MGR = id(21), OUTSIDER = id(22);
const EMP = id(31), EMP_XORG = id(32), NOT_AT_A = id(33);

const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users_stub (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.users_stub LIMIT 1 $$;
CREATE TABLE public.locations (id uuid PRIMARY KEY, name text, organization_id uuid);
CREATE TABLE public.user_locations (user_id uuid, location_id uuid);
CREATE TABLE public.schedules (id uuid PRIMARY KEY, location_id uuid, is_published boolean, published_shifts_snapshot jsonb);
CREATE TABLE public.scheduled_shifts (id uuid PRIMARY KEY, schedule_id uuid, user_id uuid, shift_date date, start_time time, end_time time, is_phantom boolean default false);
CREATE TABLE public.labor_rules (id serial PRIMARY KEY, location_id uuid UNIQUE, meal_rule_basis text, meal_break_paid boolean, meal_break_hours numeric, meal_break_duration numeric, unpaid_break_min_minutes numeric, second_meal_break_hours numeric, meal_waiver_max_hours numeric, second_meal_waiver_max_hours numeric, created_at timestamptz default now());
CREATE FUNCTION public.has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = _user_id AND location_id = _location_id) $$;
`;

let db: PGlite;
const q = async <T = any>(s: string, p: any[] = []) => (await db.query<T>(s, p)).rows;
async function as(user: string | null) {
  await db.exec('DELETE FROM auth.users_stub');
  if (user) await q('INSERT INTO auth.users_stub VALUES ($1)', [user]);
}
const flags = (loc: string, s = '2026-12-21', e = '2026-12-27') =>
  q<any>('SELECT * FROM public.cross_location_shift_flags($1, $2, $3)', [loc, s, e]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(sql);
  await db.exec(sql); // idempotent
  await db.exec(paidFnSql);
  await db.exec(sql159);
  await db.exec(sql159); // idempotent
  await q(`INSERT INTO locations VALUES ($1,'Store A',$4),($2,'Store A2',$4),($3,'Other Org Store',$5)`, [A, A2, B, ORG1, ORG2]);
  await q(`INSERT INTO user_locations VALUES ($1,$2),($3,$4),($5,$6),($7,$8),($9,$10),($11,$12),($13,$14)`,
    [MGR, A, EMP, A, EMP, A2, EMP_XORG, A, EMP_XORG, B, NOT_AT_A, A2, OUTSIDER, B]);
  // Store A (viewed) deducts a 30-min meal over 5 h; Store A2 (other) has NO meal deduction.
  await q(`INSERT INTO labor_rules (location_id, meal_rule_basis, meal_break_paid, meal_break_hours, meal_break_duration) VALUES ($1,'shift_length',false,5,30), ($2,'none',false,null,null)`, [A, A2]);
  // A2 published week with snapshot; A2 draft week; B published.
  const S_A2_PUB = id(41), S_A2_DRAFT = id(42), S_B = id(43), S_A = id(44);
  const sh = (n: number) => id(100 + n);
  await q(`INSERT INTO schedules VALUES ($1,$2,true,$3),($4,$5,false,null),($6,$7,true,null),($8,$9,true,null)`, [
    S_A2_PUB, A2, JSON.stringify([
      { id: sh(1), user_id: EMP, start_time: '12:00:00', end_time: '18:00:00', shift_date: '2026-12-22' },
      { id: sh(2), user_id: EMP, start_time: '09:00:00', end_time: '12:00:00', shift_date: '2026-12-23' },
    ]),
    S_A2_DRAFT, A2, S_B, B, S_A, A,
  ]);
  await q(`INSERT INTO scheduled_shifts (id, schedule_id, user_id, shift_date, start_time, end_time, is_phantom) VALUES
    ($1,$2,$3,'2026-12-22','12:00','18:00',false),
    ($4,$5,$6,'2026-12-23','10:00','12:00',false),
    ($7,$8,$9,'2026-12-24','12:00','18:00',false),
    ($10,$11,$12,'2026-12-22','08:00','10:00',false),
    ($13,$14,$15,'2026-12-22','08:00','10:00',false),
    ($16,$17,$18,'2026-12-25','08:00','10:00',true),
    ($19,$20,$21,'2026-12-22','06:00','07:00',false)`, [
    sh(1), S_A2_PUB, EMP,          // published, unchanged -> Published
    sh(2), S_A2_PUB, EMP,          // published but start changed -> Pending
    sh(3), S_A2_DRAFT, EMP,        // draft schedule -> Pending
    sh(4), S_B, EMP_XORG,          // other org -> never returned
    sh(5), S_A2_PUB, NOT_AT_A,     // employee not at A -> not returned for A
    sh(6), S_A2_PUB, EMP,          // phantom -> ignored
    sh(7), S_A, EMP,               // same store -> not an "other store" flag
  ]);
});


const num = (v: unknown) => Math.round(Number(v) * 100) / 100;
const priv = async () => (await q<any>(`SELECT has_function_privilege('anon','public.cross_location_shift_flags(uuid,date,date)','EXECUTE') anon,
  has_function_privilege('authenticated','public.cross_location_shift_flags(uuid,date,date)','EXECUTE') auth,
  (SELECT prosecdef FROM pg_proc WHERE proname='cross_location_shift_flags') secdef,
  (SELECT proconfig::text FROM pg_proc WHERE proname='cross_location_shift_flags') cfg,
  (SELECT count(*)::int FROM pg_proc WHERE proname='cross_location_shift_flags') n`))[0];

describe('0159 cross_location_shift_flags paid_hours', () => {
  it('returns paid_hours under the OTHER store rules (A2 has no meal rule: 6 h shift = 6, not 5.5)', async () => {
    await as(MGR);
    const rows = await flags(A);
    expect(Object.keys(rows[0]).sort()).toEqual(['end_time', 'is_published', 'location_name', 'paid_hours', 'shift_date', 'start_time', 'user_id']);
    const six = rows.find((r) => String(r.start_time).startsWith('12:00') && String(r.end_time).startsWith('18:00') && r.is_published);
    expect(num(six.paid_hours)).toBe(6);
  });

  it('a different meal rule at the other store changes its paid_hours', async () => {
    await as(MGR);
    await q(`UPDATE labor_rules SET meal_rule_basis='shift_length', meal_break_hours=5, meal_break_duration=60 WHERE location_id=$1`, [A2]);
    let rows = await flags(A);
    let six = rows.filter((r) => String(r.start_time).startsWith('12:00') && String(r.end_time).startsWith('18:00'));
    expect(six.map((r) => num(r.paid_hours))).toEqual([5, 5]);
    // Changing the VIEWED store's rules does not change other-store paid_hours.
    await q(`UPDATE labor_rules SET meal_rule_basis='none' WHERE location_id=$1`, [A]);
    rows = await flags(A);
    six = rows.filter((r) => String(r.start_time).startsWith('12:00') && String(r.end_time).startsWith('18:00'));
    expect(six.map((r) => num(r.paid_hours))).toEqual([5, 5]);
    await q(`UPDATE labor_rules SET meal_rule_basis='none' WHERE location_id=$1`, [A2]);
    await q(`UPDATE labor_rules SET meal_rule_basis='shift_length' WHERE location_id=$1`, [A]);
  });

  it('returns no raw labor-rule fields', async () => {
    await as(MGR);
    const rows = await flags(A);
    expect(Object.keys(rows[0]).some((k) => /meal|rule|break/i.test(k))).toBe(false);
  });

  it('scope unchanged: same org only, employees of this location only, no phantoms, published vs pending', async () => {
    await as(MGR);
    const rows = await flags(A);
    expect(rows.map((r) => [r.location_name, r.is_published])).toEqual([
      ['Store A2', true],
      ['Store A2', false],
      ['Store A2', false],
    ]);
    expect(rows.every((r) => r.user_id === EMP)).toBe(true);
    expect(rows.some((r) => r.user_id === EMP_XORG || r.location_name === 'Other Org Store')).toBe(false);
  });

  it('scope unchanged: access check, signed out, 45-day cap, range filter', async () => {
    await as(OUTSIDER);
    await expect(flags(A)).rejects.toThrow(/No access/);
    await as(MGR);
    await expect(flags(B)).rejects.toThrow(/No access/);
    await as(null);
    await expect(flags(A)).rejects.toThrow(/Not signed in/);
    await as(MGR);
    await expect(flags(A, '2026-12-01', '2027-02-01')).rejects.toThrow(/too large/);
    expect(await flags(A, '2026-12-23', '2026-12-23')).toHaveLength(1);
  });

  it('after DROP + CREATE: SECURITY DEFINER, search_path set, anon cannot execute, authenticated can', async () => {
    const p = await priv();
    expect(p.anon).toBe(false);
    expect(p.auth).toBe(true);
    expect(p.secdef).toBe(true);
    expect(p.n).toBe(1);
    expect(p.cfg).toMatch(/search_path=public/);
  });

  it('undo restores the 0158 function (no paid_hours) with the same grants and settings', async () => {
    await db.exec(undo159);
    const p = await priv();
    expect(p).toMatchObject({ anon: false, auth: true, secdef: true, n: 1 });
    expect(p.cfg).toMatch(/search_path=public/);
    await as(MGR);
    const rows = await flags(A);
    expect(Object.keys(rows[0]).sort()).toEqual(['end_time', 'is_published', 'location_name', 'shift_date', 'start_time', 'user_id']);
    expect(rows).toHaveLength(3);
    await db.exec(sql159);
  });
});
