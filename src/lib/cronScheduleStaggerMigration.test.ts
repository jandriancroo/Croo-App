import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const MIGRATION = 'supabase/migrations/20261222073100_cron_schedule_stagger.sql';
const sql = readFileSync(MIGRATION, 'utf8');

// Live cron.job snapshot (read-only query, 2026-12-21): all 42 active jobs.
const BEFORE: Record<string, string> = {
  'alert-push-sender': '* * * * *',
  'aloha-sync-every-2-min': '*/2 * * * *',
  'aloha-sync-yesterday-3am-pst': '0 11 * * *',
  'auto-clock-out': '*/15 * * * *',
  'auto-punch-out-early': '0 * * * *',
  'availability-insights-hourly': '0 * * * *',
  'check-alerts-sql': '*/5 * * * *',
  'check-weekly-checklist-alerts': '*/5 * * * *',
  'cleanup-internal-logs': '0 9 * * *',
  'clover-sync-every-2-min': '*/2 * * * *',
  'clover-sync-yesterday-3am-pst': '0 11 * * *',
  'day-part-pulse-every-15min': '*/15 * * * *',
  'email-batch-sender-every-5min': '*/5 * * * *',
  'email-queue-sender-every-minute': '* * * * *',
  'generate-daily-briefing-6am': '0 14 * * *',
  'goal-engine-tick': '30 * * * *',
  'google-reviews-refresh': '17 * * * *',
  'hourly-sales-pulse': '0 * * * *',
  'labor-close-habits-nightly': '0 12 * * *',
  'labor-pace-scorecard-6pm': '0 * * * *',
  'nightly-labor-maintenance': '1 11 * * *',
  'nightly-universal-update': '30 11 * * *',
  'overdue-checklist-digest': '*/15 * * * *',
  'pfg-keep-alive-every-5m': '*/5 * * * *',
  'process-maintenance-queue': '* * * * *',
  'purge-completed-week-change-log': '40 11 * * *',
  'qubeyond-sync-yesterday-3am-pst': '0 11 * * *',
  'queue-nightly-emails': '5 11 * * *',
  'queue-nightly-maintenance': '0 11 * * *',
  'recipe-costs-nightly': '50 10 * * *',
  'run-checklist-swaps': '2 * * * *',
  'send-daily-changelog': '59 7 * * *',
  'shift-overstay-every-minute': '* * * * *',
  'shift-reminder-dispatch-every-minute': '* * * * *',
  'sync-birthday-events-daily': '10 11 * * *',
  'sync-sales-every-minute': '* * * * *',
  'tablet-sessions-expire': '* * * * *',
  'theo-keep-warm': '*/5 * * * *',
  'toast-session-check': '*/5 * * * *',
  'toast-watchdog': '*/5 * * * *',
  'trigger-alarm-tasks-sql': '* * * * *',
  'vendor-sync-nightly': '20 10 * * *',
};

const APPROVED: Record<string, string> = {
  'email-queue-sender-every-minute': '1-59/2 * * * *',
  'shift-overstay-every-minute': '2-59/5 * * * *',
  'tablet-sessions-expire': '4-59/5 * * * *',
  'process-maintenance-queue': '1-59/3 * * * *',
  'aloha-sync-every-2-min': '2-59/3 * * * *',
  'clover-sync-every-2-min': '3-59/3 * * * *',
  'check-alerts-sql': '1-59/5 * * * *',
  'pfg-keep-alive-every-5m': '3-59/5 * * * *',
  'theo-keep-warm': '2-59/5 * * * *',
  'toast-watchdog': '1-59/5 * * * *',
  'check-weekly-checklist-alerts': '8,23,38,53 * * * *',
  'email-batch-sender-every-5min': '13,28,43,58 * * * *',
  'toast-session-check': '3-59/5 12,13 * * *',
  'auto-clock-out': '9,39 * * * *',
  'day-part-pulse-every-15min': '6 * * * *',
  'overdue-checklist-digest': '19,49 * * * *',
  'hourly-sales-pulse': '4 * * * *',
  'auto-punch-out-early': '7 * * * *',
  'labor-pace-scorecard-6pm': '11 * * * *',
  'availability-insights-hourly': '14 * * * *',
  'goal-engine-tick': '28 * * * *',
  'aloha-sync-yesterday-3am-pst': '2 11 * * *',
  'clover-sync-yesterday-3am-pst': '6 11 * * *',
  'qubeyond-sync-yesterday-3am-pst': '8 11 * * *',
  'queue-nightly-maintenance': '12 11 * * *',
  'cleanup-internal-logs': '8 9 * * *',
  'labor-close-habits-nightly': '8 12 * * *',
  'generate-daily-briefing-6am': '2 14 * * *',
};

const KEPT_EVERY_MINUTE = ['alert-push-sender', 'shift-reminder-dispatch-every-minute', 'sync-sales-every-minute', 'trigger-alarm-tasks-sql'];

function parseMigration(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /\('([a-z0-9-]+)',\s*'([^']+)'\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (out[m[1]]) throw new Error('duplicate job in migration: ' + m[1]);
    out[m[1]] = m[2];
  }
  return out;
}

const LIMITS: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
function fieldValid(f: string, [lo, hi]: [number, number]): boolean {
  return f.split(',').every((part) => {
    const mm = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!mm) return false;
    if (mm[2] !== undefined && +mm[2] < 1) return false;
    if (mm[1] === '*') return true;
    const [a, b] = mm[1].split('-').map(Number);
    if (a < lo || a > hi) return false;
    if (b !== undefined && (b < a || b > hi)) return false;
    return true;
  });
}
function validCron(expr: string): boolean {
  const f = expr.trim().split(/\s+/);
  return f.length === 5 && f.every((x, i) => fieldValid(x, LIMITS[i]));
}

function fieldMatch(f: string, v: number, max: number): boolean {
  return f.split(',').some((part) => {
    let step = 1;
    let range = part;
    if (part.includes('/')) { const [a, b] = part.split('/'); range = a; step = +b; }
    let lo: number, hi: number;
    if (range === '*') { lo = 0; hi = max; }
    else if (range.includes('-')) { [lo, hi] = range.split('-').map(Number); }
    else { lo = +range; hi = part.includes('/') ? max : lo; }
    return v >= lo && v <= hi && (v - lo) % step === 0;
  });
}
// pg_cron on this project runs in GMT; day-of-month/month are '*' for every job here.
function fires(expr: string, minute: number, hour: number): boolean {
  const [mi, hr] = expr.trim().split(/\s+/);
  return fieldMatch(mi, minute, 59) && fieldMatch(hr, hour, 23);
}
function minutesOf(expr: string, hour: number): number[] {
  const out: number[] = [];
  for (let m = 0; m < 60; m++) if (fires(expr, m, hour)) out.push(m);
  return out;
}
function simulate(jobs: Record<string, string>) {
  const perMinute: { hour: number; minute: number; jobs: string[] }[] = [];
  for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
    perMinute.push({ hour: h, minute: m, jobs: Object.keys(jobs).filter((n) => fires(jobs[n], m, h)) });
  }
  return {
    perMinute,
    total: perMinute.reduce((a, x) => a + x.jobs.length, 0),
    peak: Math.max(...perMinute.map((x) => x.jobs.length)),
    topOfHourPeak: Math.max(...perMinute.filter((x) => x.minute === 0).map((x) => x.jobs.length)),
  };
}

const parsed = parseMigration(sql);
const AFTER = { ...BEFORE, ...parsed };

describe('cron schedule stagger migration', () => {
  it('changes exactly the 28 approved jobs, each to the approved schedule', () => {
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(APPROVED).sort());
    expect(parsed).toEqual(APPROVED);
    for (const n of Object.keys(parsed)) expect(BEFORE[n], n + ' is a live job').toBeDefined();
  });

  it('every new schedule is valid 5-field pg_cron syntax', () => {
    for (const [n, s] of Object.entries(parsed)) expect(validCron(s), n + ' ' + s).toBe(true);
  });

  it('only alters schedules (no unschedule, no command/active change, lookup by jobname)', () => {
    expect(sql).toMatch(/cron\.alter_job\(job_id := v_jobid, schedule := r\.schedule\)/);
    expect(sql).toMatch(/FROM cron\.job j WHERE j\.jobname = r\.jobname/);
    expect(sql).not.toMatch(/cron\.unschedule|cron\.schedule\(|active\s*:=|command\s*:=/i);
  });

  it('leaves the 4 kept every-minute jobs and all other jobs untouched', () => {
    for (const n of KEPT_EVERY_MINUTE) {
      expect(parsed[n]).toBeUndefined();
      expect(sql).not.toContain("'" + n + "'");
      expect(AFTER[n]).toBe('* * * * *');
    }
    const untouched = Object.keys(BEFORE).filter((n) => !(n in APPROVED));
    expect(untouched.sort()).toEqual([
      'alert-push-sender', 'google-reviews-refresh', 'nightly-labor-maintenance', 'nightly-universal-update',
      'purge-completed-week-change-log', 'queue-nightly-emails', 'recipe-costs-nightly', 'run-checklist-swaps',
      'send-daily-changelog', 'shift-reminder-dispatch-every-minute', 'sync-birthday-events-daily',
      'sync-sales-every-minute', 'trigger-alarm-tasks-sql', 'vendor-sync-nightly',
    ].sort());
    for (const n of untouched) expect(AFTER[n]).toBe(BEFORE[n]);
    expect(Object.keys(AFTER)).toHaveLength(42);
  });

  it('keeps the live UTC hour of every nightly job and only moves its minute', () => {
    for (const n of ['aloha-sync-yesterday-3am-pst', 'clover-sync-yesterday-3am-pst', 'qubeyond-sync-yesterday-3am-pst', 'queue-nightly-maintenance', 'cleanup-internal-logs', 'labor-close-habits-nightly', 'generate-daily-briefing-6am']) {
      expect(parsed[n].split(/\s+/).slice(1)).toEqual(BEFORE[n].split(/\s+/).slice(1));
    }
  });
});

describe('24-hour simulation of all 42 active jobs', () => {
  const before = simulate(BEFORE);
  const after = simulate(AFTER);

  it('before: top of hour piled up', () => {
    expect(before.topOfHourPeak).toBeGreaterThanOrEqual(24);
  });

  it('after: top of hour :00 fires at most 4 jobs', () => {
    expect(after.topOfHourPeak).toBeLessThanOrEqual(4);
    for (const x of after.perMinute.filter((x) => x.minute === 0)) expect(x.jobs.sort()).toEqual([...KEPT_EVERY_MINUTE].sort());
  });

  it('after: no minute of the day starts more than 9 jobs', () => {
    expect(after.peak).toBeLessThanOrEqual(9);
    expect(after.peak).toBeLessThan(before.peak);
  });

  it('after: daily runs drop from ~15.4k to ~10.1k', () => {
    expect(after.total).toBeLessThan(before.total);
    expect(after.total).toBeGreaterThanOrEqual(9500);
    expect(after.total).toBeLessThanOrEqual(10200);
  });

  it('Aloha and Clover syncs never fire in the same minute, and neither shares a minute with the maintenance queue', () => {
    for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
      const a = fires(AFTER['aloha-sync-every-2-min'], m, h);
      const c = fires(AFTER['clover-sync-every-2-min'], m, h);
      const q = fires(AFTER['process-maintenance-queue'], m, h);
      expect(a && c).toBe(false);
      expect(a && q).toBe(false);
      expect(c && q).toBe(false);
    }
  });

  it('the four 3 AM nightly jobs fire in order :02, :06, :08, :12 with maintenance last', () => {
    const at = (n: string) => { const r: number[] = []; for (let h = 0; h < 24; h++) for (const m of minutesOf(AFTER[n], h)) r.push(h * 60 + m); return r; };
    const a = at('aloha-sync-yesterday-3am-pst'), c = at('clover-sync-yesterday-3am-pst'), q = at('qubeyond-sync-yesterday-3am-pst'), m = at('queue-nightly-maintenance');
    expect([a, c, q, m].map((x) => x.length)).toEqual([1, 1, 1, 1]);
    expect(a[0]).toBe(11 * 60 + 2);
    expect(c[0]).toBe(11 * 60 + 6);
    expect(q[0]).toBe(11 * 60 + 8);
    expect(m[0]).toBe(11 * 60 + 12);
    expect(a[0] < c[0] && c[0] < q[0] && q[0] < m[0]).toBe(true);
  });

  it('vendor-sync-nightly (2:20 AM PST) still runs before recipe-costs-nightly (2:50 AM PST)', () => {
    expect(AFTER['vendor-sync-nightly']).toBe('20 10 * * *');
    expect(AFTER['recipe-costs-nightly']).toBe('50 10 * * *');
  });
});

describe('toast-session-check stays inside the 5:15-5:59 AM PT window in PST and PDT', () => {
  // Mirrors public._toast_session_check_due(): PT hour = 5 AND PT minute >= 15.
  const ptParts = (utcHour: number, minute: number, offset: number) => ({ h: (utcHour - offset + 24) % 24, m: minute });
  it('only scheduled in UTC hours 12 and 13', () => {
    const hours = new Set<number>();
    for (let h = 0; h < 24; h++) if (minutesOf(AFTER['toast-session-check'], h).length) hours.add(h);
    expect([...hours].sort()).toEqual([12, 13]);
  });
  it('effective runs (after the SQL gate) are 5:18-5:58 AM PT in both PST and PDT', () => {
    for (const offset of [8, 7]) {
      const runs: string[] = [];
      for (let h = 0; h < 24; h++) for (const m of minutesOf(AFTER['toast-session-check'], h)) {
        const p = ptParts(h, m, offset);
        if (p.h === 5 && p.m >= 15) runs.push(p.h + ':' + p.m);
      }
      expect(runs).toEqual(['5:18', '5:23', '5:28', '5:33', '5:38', '5:43', '5:48', '5:53', '5:58']);
    }
  });
});

describe('day-part-pulse once hourly at :06', () => {
  it('fires once per hour, at minute 6', () => {
    for (let h = 0; h < 24; h++) expect(minutesOf(AFTER['day-part-pulse-every-15min'], h)).toEqual([6]);
  });

  it('minute 6 is inside the local_minutes < 15 landing window in send_day_part_pulse()', () => {
    const dir = 'supabase/migrations';
    const defs = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
      .map((f) => readFileSync(dir + '/' + f, 'utf8'))
      .filter((t) => /FUNCTION\s+public\.send_day_part_pulse\s*\(/i.test(t));
    expect(defs.length).toBeGreaterThan(0);
    const latest = defs[defs.length - 1];
    const windows = [...latest.matchAll(/local_minutes\s*<\s*(\d+)/g)].map((m) => +m[1]);
    expect(windows.length).toBeGreaterThan(0);
    for (const w of windows) expect(6).toBeLessThan(w);
    // No other minute gate (e.g. requiring a specific minute) exists.
    expect(latest).not.toMatch(/local_minutes\s*(=|>=|>)\s*\d+/);
  });
});
