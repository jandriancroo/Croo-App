// PGlite tests for 0172: six-hour meal waiver override (flag only). Ryan, Dec 24 2026.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const mig = readFileSync('supabase/migrations/0172_six_hour_meal_waiver_flag.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/0172_six_hour_meal_waiver_flag.down.sql', 'utf8');
const fn0005 = readFileSync('drizzle/migrations/0005_shift_flags_estimated_end.sql', 'utf8');

const PD = '00000000-0000-0000-0000-0000000000d1';
const PS = '00000000-0000-0000-0000-0000000000d2';
const HM = '00000000-0000-0000-0000-0000000000d3';
const EMP = '00000000-0000-0000-0000-00000000e001';

// shift length in minutes -> clock_in punch id
const cid = (loc: string, min: number) => `00000000-0000-0000-${loc.slice(-4)}-${String(min).padStart(12, '0')}`;
const LENGTHS = [270, 300, 301, 330, 360, 361, 420];

const BASE = `
CREATE SCHEMA auth;
CREATE TABLE public.locations (id uuid PRIMARY KEY, name text);
CREATE TABLE public.location_settings (location_id uuid, timezone text);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, hourly_wage numeric, birthday date);
CREATE TABLE public.wage_history (id uuid DEFAULT gen_random_uuid(), user_id uuid, hourly_wage numeric, effective_date date, created_at timestamptz DEFAULT now());
CREATE TABLE public.time_punches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, location_id uuid, punch_type text, punch_time timestamptz, is_auto_punched_out boolean DEFAULT false);
CREATE TABLE public.labor_shift_resolutions (id uuid DEFAULT gen_random_uuid(), clock_in_punch_id uuid, resolution text);
CREATE TABLE public.labor_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid UNIQUE, rule_name text,
  meal_rule_basis text DEFAULT 'law', meal_break_hours numeric, meal_break_duration numeric, unpaid_break_min_minutes numeric,
  meal_waiver_max_hours numeric, second_meal_break_hours numeric, second_meal_waiver_max_hours numeric,
  meal_deadline_hours numeric, long_break_grace_minutes numeric, long_shift_hours numeric,
  split_shift_enabled boolean, split_shift_gap_minutes numeric, min_hours_between_shifts numeric,
  flag_rest_breaks boolean, rest_break_hours numeric, minor_rules jsonb, workweek_start_dow int,
  daily_overtime_threshold numeric, daily_double_time_threshold numeric, weekly_overtime_threshold numeric,
  seventh_day_rule boolean, daily_ot_max_wage numeric, daily_ot_window text
);
CREATE TABLE public.test_shifts (location_id uuid, user_id uuid, business_date date, clock_in_punch_id uuid, clock_in timestamptz, clock_out timestamptz, worked_sec numeric);
CREATE FUNCTION public.business_date(_location_id uuid, _at timestamptz DEFAULT now()) RETURNS date LANGUAGE sql AS $$ SELECT DATE '2026-12-24' $$;
CREATE FUNCTION public._payroll_classify(_shifts jsonb, _rules jsonb, _wage numeric) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION public._labor_pair_shifts(_location_id uuid, _date date, _live boolean, _new_rule boolean DEFAULT NULL)
RETURNS TABLE(user_id uuid, business_date date, clock_in_punch_id uuid, clock_in timestamptz, clock_out timestamptz,
  worked_sec numeric, unpaid_sec numeric, paid_break_sec numeric, open_shift_live boolean, missing_clock_out boolean,
  unclosed_break_count integer, clock_out_punch_id uuid, estimated_end timestamptz, estimated boolean, max_unpaid_break_sec numeric)
LANGUAGE sql STABLE AS $$
  SELECT s.user_id, s.business_date, s.clock_in_punch_id, s.clock_in, s.clock_out, s.worked_sec, 0::numeric, 0::numeric,
         false, false, 0, NULL::uuid, NULL::timestamptz, false, 0::numeric
    FROM public.test_shifts s WHERE s.location_id = _location_id AND s.business_date = _date
$$;
`;

let db: PGlite;
const q = async <T = any>(s: string, p: any[] = []) => (await db.query<T>(s, p)).rows;

async function flagsFor(loc: string) {
  const rows = await q<any>('SELECT clock_in_punch_id, paid_min, flags FROM public._shift_flags_with_rules($1, $2, $3, public.effective_labor_rules($1))', [loc, '2026-12-21', '2026-12-21']);
  const out: Record<number, { paid: number; noMeal: boolean; all: string[] }> = {};
  for (const min of LENGTHS) {
    const r = rows.find((x: any) => x.clock_in_punch_id === cid(loc, min));
    out[min] = { paid: r?.paid_min, noMeal: (r?.flags || []).includes('no_meal_break'), all: r?.flags || [] };
  }
  return out;
}

let before: Record<string, any> = {};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  // effective_labor_rules from 0003 (to_jsonb of the labor_rules row).
  const f3 = readFileSync('drizzle/migrations/0003_labor_rules_unification_functions.sql', 'utf8');
  const start = f3.indexOf('CREATE OR REPLACE FUNCTION public.effective_labor_rules');
  await db.exec(f3.slice(start, f3.indexOf('$$;', start) + 3));
  await db.exec(fn0005);
  await q(`INSERT INTO locations VALUES ($1,'Blaze Pizza Palm Desert'),($2,'Palm Springs'),($3,'Hemet')`, [PD, PS, HM]);
  for (const loc of [PD, PS, HM]) {
    await q(`INSERT INTO labor_rules (location_id, meal_rule_basis, meal_break_hours, meal_break_duration) VALUES ($1,'law',5,30)`, [loc]);
    for (const min of LENGTHS) {
      await q(`INSERT INTO test_shifts VALUES ($1,$2,'2026-12-21',$3,$4::timestamptz,$4::timestamptz + make_interval(mins => $5), $6)`,
        [loc, EMP, cid(loc, min), '2026-12-21T17:00:00Z', min, min * 60]);
    }
  }
  for (const loc of [PD, PS, HM]) before[loc] = await flagsFor(loc);
  await db.exec(mig);
  await db.exec(mig); // idempotent
}, 60000);

describe('0172 six-hour meal waiver flag', () => {
  it('adds the column default false and turns it on only for Palm Desert and Palm Springs', async () => {
    const rows = await q<any>('SELECT l.name, lr.six_hour_meal_waiver_flag AS f, lr.meal_waiver_max_hours AS w FROM labor_rules lr JOIN locations l ON l.id = lr.location_id ORDER BY l.name');
    expect(rows).toEqual([
      { name: 'Blaze Pizza Palm Desert', f: true, w: null },
      { name: 'Hemet', f: false, w: null },
      { name: 'Palm Springs', f: true, w: null },
    ]);
  });

  it('before: shifts over 5 h with no meal are flagged', () => {
    for (const loc of [PD, PS, HM]) {
      expect(before[loc][270].noMeal).toBe(false);
      expect(before[loc][300].noMeal).toBe(false);
      for (const m of [301, 330, 360, 361, 420]) expect(before[loc][m].noMeal).toBe(true);
    }
  });

  it('Palm Desert / Palm Springs: over 5 h up to 6 h no longer flagged; past 6 h still flagged', async () => {
    for (const loc of [PD, PS]) {
      const f = await flagsFor(loc);
      expect(f[301].noMeal).toBe(false);
      expect(f[330].noMeal).toBe(false);
      expect(f[360].noMeal).toBe(false);
      expect(f[361].noMeal).toBe(true);
      expect(f[420].noMeal).toBe(true);
    }
  });

  it('other stores unchanged', async () => {
    expect(await flagsFor(HM)).toEqual(before[HM]);
  });

  it('paid minutes unchanged everywhere', async () => {
    for (const loc of [PD, PS, HM]) {
      const f = await flagsFor(loc);
      for (const m of LENGTHS) expect(f[m].paid).toBe(before[loc][m].paid);
    }
  });

  it('turning it off restores the old flags', async () => {
    await q('UPDATE labor_rules SET six_hour_meal_waiver_flag = false WHERE location_id = $1', [PD]);
    expect(await flagsFor(PD)).toEqual(before[PD]);
    await q('UPDATE labor_rules SET six_hour_meal_waiver_flag = true WHERE location_id = $1', [PD]);
  });

  it('does not touch policies, pay functions or meal_waiver_max_hours', () => {
    expect(mig).not.toMatch(/(CREATE|ALTER|DROP)\s+POLICY/i);
    expect(mig).not.toMatch(/FUNCTION\s+public\.(labor_shifts|_store_labor|_labor_pair_shifts|_payroll_classify)/i);
    expect(mig).not.toMatch(/SET\s+meal_waiver_max_hours/i);
  });

  it('undo restores the 0005 function and drops the column', async () => {
    await db.exec(undo);
    const cols = await q<any>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'labor_rules' AND column_name = 'six_hour_meal_waiver_flag'`);
    expect(cols.length).toBe(0);
    expect(await flagsFor(PS)).toEqual(before[PS]);
  });
});
