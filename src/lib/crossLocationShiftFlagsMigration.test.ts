// @vitest-environment node
// PGlite tests for 0158 cross-store double-booking flag (Ryan, Dec 15 2026).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const sql = readFileSync('drizzle/migrations/0158_cross_location_shift_flags.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/0158_cross_location_shift_flags.down.sql', 'utf8');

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
  await q(`INSERT INTO locations VALUES ($1,'Store A',$4),($2,'Store A2',$4),($3,'Other Org Store',$5)`, [A, A2, B, ORG1, ORG2]);
  await q(`INSERT INTO user_locations VALUES ($1,$2),($3,$4),($5,$6),($7,$8),($9,$10),($11,$12),($13,$14)`,
    [MGR, A, EMP, A, EMP, A2, EMP_XORG, A, EMP_XORG, B, NOT_AT_A, A2, OUTSIDER, B]);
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

describe('0158 cross_location_shift_flags', () => {
  it('manager at A sees A employee shifts at A2 in the same org, with published vs pending', async () => {
    await as(MGR);
    const rows = await flags(A);
    expect(rows.map((r) => [r.shift_date instanceof Date ? r.shift_date.toISOString().slice(0, 10) : String(r.shift_date), r.location_name, r.is_published])).toEqual([
      ['2026-12-22', 'Store A2', true],
      ['2026-12-23', 'Store A2', false],
      ['2026-12-24', 'Store A2', false],
    ]);
    expect(rows.every((r) => r.user_id === EMP)).toBe(true);
    expect(Object.keys(rows[0]).sort()).toEqual(['end_time', 'is_published', 'location_name', 'shift_date', 'start_time', 'user_id']);
  });

  it('nothing for an employee scheduled only at another org\'s store', async () => {
    await as(MGR);
    const rows = await flags(A);
    expect(rows.some((r) => r.user_id === EMP_XORG)).toBe(false);
    expect(rows.some((r) => r.location_name === 'Other Org Store')).toBe(false);
  });

  it('error for a location the caller cannot access, and when signed out', async () => {
    await as(OUTSIDER);
    await expect(flags(A)).rejects.toThrow(/No access/);
    await as(MGR);
    await expect(flags(B)).rejects.toThrow(/No access/);
    await as(null);
    await expect(flags(A)).rejects.toThrow(/Not signed in/);
  });

  it('caps the date range at 45 days and limits results to the range', async () => {
    await as(MGR);
    await expect(flags(A, '2026-12-01', '2027-02-01')).rejects.toThrow(/too large/);
    expect(await flags(A, '2026-12-23', '2026-12-23')).toHaveLength(1);
  });

  it('anon and PUBLIC cannot execute; authenticated can', async () => {
    const p = await q<any>(`SELECT has_function_privilege('anon','public.cross_location_shift_flags(uuid,date,date)','EXECUTE') anon,
      has_function_privilege('authenticated','public.cross_location_shift_flags(uuid,date,date)','EXECUTE') auth,
      (SELECT prosecdef FROM pg_proc WHERE proname='cross_location_shift_flags') secdef`);
    expect(p[0]).toEqual({ anon: false, auth: true, secdef: true });
  });

  it('undo drops the function', async () => {
    await db.exec(undo);
    const p = await q<any>(`SELECT count(*)::int n FROM pg_proc WHERE proname='cross_location_shift_flags'`);
    expect(p[0].n).toBe(0);
  });
});
