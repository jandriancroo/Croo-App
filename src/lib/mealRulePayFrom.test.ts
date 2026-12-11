// @vitest-environment node
// Part 1 per-store meal break rule (migration 0142), proved in in-memory PostgreSQL. No live data is touched.
// The pre-0142 _labor_pair_shifts is the exact live definition (read 2026-12-10), kept as a fixture,
// so "rule off" is checked as byte-for-byte the same numbers as before.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const LOC = U(100), LOC2 = U(101), W1 = U(1), W2 = U(2), MGR = U(3), SUPER = U(4);
const DAY = '2026-11-10';
let db: PGlite;
const LIVE_PAIR = readFileSync('src/lib/__fixtures__/labor_pair_shifts_pre0142.sql', 'utf8');
const MIGRATION = readFileSync('drizzle/migrations/0142_meal_rule_pay_from.sql', 'utf8');

async function as(role: 'authenticated' | 'anon' | 'service_role', sub?: string) {
  const claims = JSON.stringify({ ...(sub ? { sub } : {}), role });
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '${claims}', false); SET ROLE ${role};`);
}
async function asOwner() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
}
const q = async <T = any>(sql: string, p: any[] = []) => (await db.query<T>(sql, p)).rows;

const COLS = `user_id, business_date, clock_in_punch_id, clock_in, clock_out, worked_sec, unpaid_sec, paid_break_sec,
  open_shift_live, missing_clock_out, unclosed_break_count, clock_out_punch_id, estimated_end, estimated, max_unpaid_break_sec`;
const pairs = (fn: string, loc: string, day: string, extra = '') =>
  q(`SELECT ${COLS} FROM ${fn}('${loc}', '${day}'::date, false, true${extra}) ORDER BY user_id, clock_in`);

let pid = 0;
/** One shift on DAY for a worker: clock in 16:00 UTC, then breaks (minutes, may be fractional), clock out 8h later. */
async function shift(user: string, loc: string, breaks: number[], opts: { day?: string; openBreakAtOut?: boolean; noOut?: boolean } = {}) {
  const d = opts.day ?? DAY;
  const t0 = Date.parse(`${d}T16:00:00Z`);
  const ins = async (type: string, ms: number) => {
    pid++;
    await db.exec(`INSERT INTO time_punches(id,user_id,punch_type,punch_time,location_id)
      VALUES ('${`bbbbbbbb-0000-4000-8000-${String(pid).padStart(12, '0')}`}','${user}','${type}','${new Date(ms).toISOString()}','${loc}')`);
  };
  await ins('clock_in', t0);
  let t = t0 + 2 * 3600e3;
  for (const m of breaks) {
    await ins('break_start', t);
    await ins('break_end', t + m * 60e3);
    t += m * 60e3 + 3600e3;
  }
  if (opts.openBreakAtOut) await ins('break_start', t0 + 7.5 * 3600e3);
  if (!opts.noOut) await ins('clock_out', t0 + 8 * 3600e3);
}

const BREAKS = [10, 19.9, 20, 24.9, 25, 29.9, 30, 30.2, 31, 45, 90];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE super_admins(user_id uuid PRIMARY KEY);
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, punch_type text, punch_time timestamptz, location_id uuid);
    CREATE TABLE labor_shift_resolutions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), clock_in_punch_id uuid, resolution text);
    -- Same columns 0142 and the functions read (live has more; they are untouched).
    CREATE TABLE labor_rules(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid UNIQUE, created_at timestamptz DEFAULT now(),
      unpaid_break_min_minutes integer DEFAULT 30, duplicate_tap_minutes integer DEFAULT 5,
      max_open_shift_hours numeric, auto_clock_out_after_close_min integer,
      meal_break_duration integer, meal_break_paid boolean DEFAULT false, rest_break_duration integer);
    GRANT SELECT, UPDATE ON labor_rules TO authenticated, service_role;
    CREATE TABLE refresh_log(location_id uuid, from_date date, at timestamptz DEFAULT clock_timestamp());
    GRANT INSERT ON refresh_log TO authenticated, service_role;
    CREATE FUNCTION labor_source_for(uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'punch_clock' $$;
    CREATE FUNCTION labor_new_rule_start() RETURNS date LANGUAGE sql STABLE AS $$ SELECT DATE '2026-09-26' $$;
    CREATE FUNCTION business_day_window(_location_id uuid, _date date) RETURNS TABLE(start_at timestamptz, end_at timestamptz)
      LANGUAGE sql STABLE AS $$ SELECT (_date::timestamp AT TIME ZONE 'UTC'), ((_date + 1)::timestamp AT TIME ZONE 'UTC') $$;
    CREATE FUNCTION business_date(_location_id uuid, _at timestamptz DEFAULT now()) RETURNS date
      LANGUAGE sql STABLE AS $$ SELECT (_at AT TIME ZONE 'UTC')::date $$;
    CREATE FUNCTION labor_estimated_end(uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT NULL::timestamptz $$;
    CREATE FUNCTION is_super_admin(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM super_admins WHERE user_id = $1) $$;
    CREATE FUNCTION _labor_cache_refresh_from(_location_id uuid, _from date) RETURNS void LANGUAGE sql SECURITY DEFINER AS
      $$ INSERT INTO refresh_log(location_id, from_date) VALUES (_location_id, _from) $$;
    INSERT INTO locations VALUES ('${LOC}'), ('${LOC2}');
    INSERT INTO super_admins VALUES ('${SUPER}');
  `);
  // Live state before 0142: the 4-arg function with live grants, and the live cache trigger.
  await db.exec(LIVE_PAIR + ';');
  await db.exec(`
    REVOKE ALL ON FUNCTION _labor_pair_shifts(uuid, date, boolean, boolean) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION _labor_pair_shifts(uuid, date, boolean, boolean) TO service_role;
    CREATE FUNCTION trg_labor_rules_cache() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      IF NEW.unpaid_break_min_minutes IS DISTINCT FROM OLD.unpaid_break_min_minutes
         OR NEW.max_open_shift_hours IS DISTINCT FROM OLD.max_open_shift_hours
         OR NEW.duplicate_tap_minutes IS DISTINCT FROM OLD.duplicate_tap_minutes
         OR NEW.auto_clock_out_after_close_min IS DISTINCT FROM OLD.auto_clock_out_after_close_min THEN
        PERFORM public._labor_cache_refresh_from(NEW.location_id, NULL);
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER trg_labor_rules_cache AFTER UPDATE ON labor_rules FOR EACH ROW EXECUTE FUNCTION trg_labor_rules_cache();
  `);
  // The same pre-0142 body under another name, to compare old vs new on the same punches.
  await db.exec(LIVE_PAIR.replace('FUNCTION public._labor_pair_shifts(', 'FUNCTION public._labor_pair_shifts_old(') + ';');
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // idempotent: a second run is harmless
}, 60000);

beforeEach(async () => {
  await asOwner();
  await db.exec(`DELETE FROM time_punches; DELETE FROM labor_shift_resolutions; DELETE FROM refresh_log;
    ALTER TABLE labor_rules DISABLE TRIGGER USER; DELETE FROM labor_rules; ALTER TABLE labor_rules ENABLE TRIGGER USER;
    INSERT INTO labor_rules(location_id, meal_break_duration, meal_break_paid, rest_break_duration)
      VALUES ('${LOC}', 30, false, 10), ('${LOC2}', NULL, false, NULL);`);
  pid = 0;
});

async function seedBattery(loc = LOC) {
  // W1: one break of every length (one shift per break length, on consecutive days)
  for (let i = 0; i < BREAKS.length; i++) {
    const d = new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 86400e3).toISOString().slice(0, 10);
    await shift(W1, loc, [BREAKS[i]], { day: d });
  }
  // W2 on DAY: two breaks, plus an open break at clock-out; and one with no clock-out
  await shift(W2, loc, [10, 35], { openBreakAtOut: true });
  await shift(W2, loc, [32], { day: '2026-11-12', noOut: true });
}
const DAYS = Array.from({ length: BREAKS.length + 1 }, (_, i) => new Date(Date.parse(`${DAY}T00:00:00Z`) + i * 86400e3).toISOString().slice(0, 10));

async function sameAsOld(loc: string) {
  for (const d of DAYS) {
    const a = await pairs('_labor_pair_shifts_old', loc, d);
    const b = await pairs('_labor_pair_shifts', loc, d);
    expect(b, `day ${d}`).toEqual(a);
  }
}
const setRule = async (sql: string, past = true) => {
  await asOwner();
  try {
    await db.exec(`BEGIN; ${past ? "SET LOCAL app.allow_past_meal_rule_pay_from = 'on';" : ''} ${sql}; COMMIT;`);
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
};

describe('0142 shape', () => {
  it('only the 5-arg pairing function exists; anon/authenticated still cannot call it, service_role can', async () => {
    const fns = await q<{ a: string }>(`SELECT pg_get_function_identity_arguments(p.oid) a FROM pg_proc p WHERE proname = '_labor_pair_shifts'`);
    expect(fns.map((f) => f.a)).toEqual(['_location_id uuid, _date date, _live boolean, _new_rule boolean, _meal_rule_override boolean']);
    const priv = await q<any>(`SELECT has_function_privilege('anon', '_labor_pair_shifts(uuid,date,boolean,boolean,boolean)', 'EXECUTE') anon,
      has_function_privilege('authenticated', '_labor_pair_shifts(uuid,date,boolean,boolean,boolean)', 'EXECUTE') auth,
      has_function_privilege('service_role', '_labor_pair_shifts(uuid,date,boolean,boolean,boolean)', 'EXECUTE') svc`);
    expect(priv[0]).toEqual({ anon: false, auth: false, svc: true });
  });
  it('callers with 3 or 4 positional args still resolve', async () => {
    await seedBattery();
    expect((await q(`SELECT * FROM _labor_pair_shifts('${LOC}', '${DAY}', false)`)).length).toBeGreaterThan(0);
    expect((await q(`SELECT * FROM _labor_pair_shifts('${LOC}', '${DAY}', false, true)`)).length).toBeGreaterThan(0);
  });
  it('every store starts with no date (off)', async () => {
    expect(await q(`SELECT count(*)::int n FROM labor_rules WHERE meal_rule_pay_from IS NOT NULL`)).toEqual([{ n: 0 }]);
  });
});

describe('zero change unless a store has a start date that has arrived', () => {
  it('no start date: identical to the old function for every break length (30 min unpaid, paid off)', async () => {
    await seedBattery();
    await sameAsOld(LOC);
  });
  it('no start date: identical even when meal length is 20 and "Meal break is paid" is on (settings ignored until the date)', async () => {
    await db.exec(`UPDATE labor_rules SET meal_break_duration = 20, meal_break_paid = true WHERE location_id = '${LOC}'`);
    await seedBattery();
    await sameAsOld(LOC);
  });
  it('future start date: identical for every day before it', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 20, meal_break_paid = true, meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`, false);
    await seedBattery();
    await sameAsOld(LOC);
    // and "today" too
    const today = (await q<{ d: string }>(`SELECT to_char(business_date('${LOC}', now()), 'YYYY-MM-DD') d`))[0].d;
    await shift(W1, LOC, [25], { day: today });
    expect(await pairs('_labor_pair_shifts', LOC, today)).toEqual(await pairs('_labor_pair_shifts_old', LOC, today));
  });
  it('blank meal length store turned on: still 30 min / unpaid = zero change (what every active store has)', async () => {
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC2}'`);
    await seedBattery(LOC2);
    await sameAsOld(LOC2);
  });
  it('30 / unpaid store turned on: zero change', async () => {
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery();
    await sameAsOld(LOC);
  });
});

const one = async (loc: string, d: string, user = W1) => (await pairs('_labor_pair_shifts', loc, d)).find((r: any) => r.user_id === user);

describe('start date active: the store settings decide', () => {
  it('meal length 20, unpaid: 20+ min breaks come off paid time, shorter stay paid; days before the date unchanged', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 20, meal_break_paid = false, meal_rule_pay_from = DATE '2026-11-12' WHERE location_id = '${LOC}'`);
    await seedBattery();
    // 11-10 (10 min) and 11-11 (19.9 min) are BEFORE the date: old rule
    for (const d of ['2026-11-10', '2026-11-11']) {
      expect(await pairs('_labor_pair_shifts', LOC, d)).toEqual(await pairs('_labor_pair_shifts_old', LOC, d));
    }
    const idx = (m: number) => DAYS[BREAKS.indexOf(m)];
    expect(idx(20)).toBe('2026-11-12');
    // exactly 20 min on the start date -> comes off paid time now (>= 20)
    const r = await one(LOC, idx(20));
    expect(Number(r.unpaid_sec)).toBe(20 * 60);
    expect(Number(r.paid_break_sec)).toBe(0);
    expect(Number(r.max_unpaid_break_sec)).toBe(20 * 60);
    expect(Number(r.worked_sec)).toBe(8 * 3600);
    // 24.9 min -> unpaid (the old rule would have paid it)
    expect(Number((await one(LOC, idx(24.9))).unpaid_sec)).toBeCloseTo(24.9 * 60, 3);
    expect(Number((await one(LOC, idx(24.9))).paid_break_sec)).toBe(0);
    // 45 min -> unpaid, same as before
    expect(Number((await one(LOC, idx(45))).unpaid_sec)).toBe(45 * 60);
  });

  it('meal length 30 + "Meal break is paid" ON: meal breaks stay paid (nothing comes off)', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 30, meal_break_paid = true, meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery();
    for (let i = 0; i < BREAKS.length; i++) {
      const r = await one(LOC, DAYS[i]);
      expect(Number(r.unpaid_sec), `break ${BREAKS[i]}`).toBe(0);
      expect(Number(r.paid_break_sec)).toBeCloseTo(BREAKS[i] * 60, 3);
      // a taken meal still counts as a meal for the "missing meal" flag
      expect(Number(r.max_unpaid_break_sec)).toBeCloseTo(BREAKS[i] >= 30 ? BREAKS[i] * 60 : 0, 3);
    }
  });

  it('meal length 25, unpaid: 24.9 paid, 25 unpaid, 29.9 unpaid (custom length decides)', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 25, meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery();
    const idx = (m: number) => DAYS[BREAKS.indexOf(m)];
    expect(Number((await one(LOC, idx(24.9))).unpaid_sec)).toBe(0);
    expect(Number((await one(LOC, idx(25))).unpaid_sec)).toBe(25 * 60);
    expect(Number((await one(LOC, idx(29.9))).unpaid_sec)).toBeCloseTo(29.9 * 60, 3);
    expect(Number((await one(LOC, idx(10))).paid_break_sec)).toBe(10 * 60);
  });

  it('two breaks + open break at clock-out follow the same rule (W2, length 20, paid on vs off)', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 20, meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery();
    const off = await one(LOC, DAY, W2);
    expect(Number(off.unpaid_sec)).toBe(35 * 60 + 30 * 60); // 35-min break + 30-min open break at clock-out
    expect(Number(off.paid_break_sec)).toBe(10 * 60);
    await setRule(`UPDATE labor_rules SET meal_break_paid = true WHERE location_id = '${LOC}'`);
    const on = await one(LOC, DAY, W2);
    expect(Number(on.unpaid_sec)).toBe(0);
    expect(Number(on.paid_break_sec)).toBe(75 * 60);
  });

  it('the other store is not affected by this store\'s date', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 20, meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery(LOC2);
    await sameAsOld(LOC2);
  });

  it('dry-run override: true forces the rule on, false forces it off, without any date', async () => {
    await db.exec(`UPDATE labor_rules SET meal_break_duration = 20 WHERE location_id = '${LOC}'`);
    await seedBattery();
    const d = DAYS[BREAKS.indexOf(24.9)];
    const forced = (await pairs('_labor_pair_shifts', LOC, d, ', true')).find((r: any) => r.user_id === W1);
    expect(Number(forced.unpaid_sec)).toBeCloseTo(24.9 * 60, 3);
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    expect(await pairs('_labor_pair_shifts', LOC, d, ', false')).toEqual(await pairs('_labor_pair_shifts_old', LOC, d));
  });

  it('undo: clearing the date restores the old numbers', async () => {
    await setRule(`UPDATE labor_rules SET meal_break_duration = 20, meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await seedBattery();
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = NULL WHERE location_id = '${LOC}'`);
    await sameAsOld(LOC);
  });
});

describe('who can turn it on, and safety checks', () => {
  const upd = (sql: string) => db.exec(sql);
  it('a manager saving labor rules cannot set or change the date', async () => {
    await as('authenticated', MGR);
    await expect(upd(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`)).rejects.toThrow(/only a super admin/);
    // ...but can still save other fields, including meal settings, while it is off
    await upd(`UPDATE labor_rules SET meal_break_paid = true, meal_break_duration = 15 WHERE location_id = '${LOC}'`);
    await asOwner();
    expect((await q(`SELECT meal_break_paid, meal_break_duration FROM labor_rules WHERE location_id = '${LOC}'`))[0]).toEqual({ meal_break_paid: true, meal_break_duration: 15 });
  });
  it('a super admin and the service role can set a future date', async () => {
    await as('authenticated', SUPER);
    await upd(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`);
    await as('service_role');
    await upd(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-08' WHERE location_id = '${LOC}'`);
    await asOwner();
    expect((await q<any>(`SELECT to_char(meal_rule_pay_from,'YYYY-MM-DD') d FROM labor_rules WHERE location_id = '${LOC}'`))[0].d).toBe('2027-01-08');
  });
  it('a date in the past is refused (would re-price old days) unless a dry run opts in', async () => {
    await expect(upd(`UPDATE labor_rules SET meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`)).rejects.toThrow(/today or later/);
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '${DAY}' WHERE location_id = '${LOC}'`);
    await expect(setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2026-09-01' WHERE location_id = '${LOC}'`)).rejects.toThrow(/on or after/);
  });
  it('while on: meal length under 20 or not longer than the rest break is refused', async () => {
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`, false);
    await expect(upd(`UPDATE labor_rules SET meal_break_duration = 15 WHERE location_id = '${LOC}'`)).rejects.toThrow(/at least 20/);
    await expect(upd(`UPDATE labor_rules SET meal_break_duration = 20, rest_break_duration = 20 WHERE location_id = '${LOC}'`)).rejects.toThrow(/longer than the rest break/);
    await upd(`UPDATE labor_rules SET meal_break_duration = 20, rest_break_duration = 10 WHERE location_id = '${LOC}'`);
  });
  it('turning it off is always allowed for a super admin', async () => {
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`, false);
    await as('authenticated', SUPER);
    await upd(`UPDATE labor_rules SET meal_rule_pay_from = NULL WHERE location_id = '${LOC}'`);
  });
});

describe('cached labor refresh', () => {
  const log = () => q<any>(`SELECT location_id, to_char(from_date,'YYYY-MM-DD') f FROM refresh_log ORDER BY at`);
  it('setting, moving and clearing the date refresh from the earlier date', async () => {
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-08' WHERE location_id = '${LOC}'`, false);
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`, false);
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = NULL WHERE location_id = '${LOC}'`, false);
    expect(await log()).toEqual([
      { location_id: LOC, f: '2027-01-08' }, { location_id: LOC, f: '2027-01-01' }, { location_id: LOC, f: '2027-01-01' },
    ]);
  });
  it('meal settings change: refresh only while the rule is on', async () => {
    await db.exec(`UPDATE labor_rules SET meal_break_paid = true WHERE location_id = '${LOC}'`);
    expect(await log()).toEqual([]);
    await setRule(`UPDATE labor_rules SET meal_rule_pay_from = DATE '2027-01-01' WHERE location_id = '${LOC}'`, false);
    await db.exec(`DELETE FROM refresh_log; UPDATE labor_rules SET meal_break_paid = false WHERE location_id = '${LOC}'`);
    expect(await log()).toEqual([{ location_id: LOC, f: '2027-01-01' }]);
  });
  it('the existing refresh conditions are unchanged', async () => {
    await db.exec(`UPDATE labor_rules SET duplicate_tap_minutes = 6 WHERE location_id = '${LOC}'`);
    expect(await log()).toEqual([{ location_id: LOC, f: null }]);
  });
});

describe('undo SQL (SHARED_WORKSPACE/undo/0142_meal_rule_pay_from.down.sql)', () => {
  it('restores the 4-arg live function, its grants, the old cache trigger, and drops the guard', async () => {
    await seedBattery();
    const before = await pairs('_labor_pair_shifts_old', LOC, DAY);
    await db.exec(readFileSync('SHARED_WORKSPACE/undo/0142_meal_rule_pay_from.down.sql', 'utf8'));
    const fns = await q<{ a: string }>(`SELECT pg_get_function_identity_arguments(p.oid) a FROM pg_proc p WHERE proname = '_labor_pair_shifts'`);
    expect(fns.map((f) => f.a)).toEqual(['_location_id uuid, _date date, _live boolean, _new_rule boolean']);
    expect((await q<any>(`SELECT has_function_privilege('authenticated', '_labor_pair_shifts(uuid,date,boolean,boolean)', 'EXECUTE') a`))[0].a).toBe(false);
    expect(await pairs('_labor_pair_shifts', LOC, DAY)).toEqual(before);
    expect(await q(`SELECT tgname FROM pg_trigger WHERE tgname = 'trg_labor_rules_meal_rule_guard'`)).toEqual([]);
    await db.exec(`DELETE FROM refresh_log; UPDATE labor_rules SET meal_break_paid = true WHERE location_id = '${LOC}'`);
    expect(await q(`SELECT * FROM refresh_log`)).toEqual([]);
  });
});
