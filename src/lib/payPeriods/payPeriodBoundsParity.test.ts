// RC-166: the server's pay period math (0164 _pay_period_bounds) must match the app's single source of truth
// (buildPayPeriods). Runs the SQL in PGlite against every period Time Tracking lists, day by day.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildPayPeriods } from './payPeriods';

const sql = readFileSync('drizzle/migrations/0164_paid_time_off_eligibility.sql', 'utf8');
const fn = sql.match(/CREATE OR REPLACE FUNCTION public\._pay_period_bounds[\s\S]*?\n\$\$;/)![0];

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await db.exec(fn);
});
afterAll(() => vi.useRealTimers());

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

describe('SQL pay period bounds == buildPayPeriods', () => {
  const configs = [
    { pay_period_type: 'biweekly', pay_period_start_date: '2025-12-08' },
    { pay_period_type: 'biweekly', pay_period_start_date: '2026-07-19' },
    { pay_period_type: 'biweekly', pay_period_start_date: null },
    { pay_period_type: 'weekly', pay_period_start_date: '2025-12-08' },
    { pay_period_type: 'weekly', pay_period_start_date: null },
    { pay_period_type: 'semimonthly', pay_period_start_date: null },
    { pay_period_type: 'monthly', pay_period_start_date: '2026-01-05' },
  ];
  for (const cfg of configs) {
    it(cfg.pay_period_type + ' / ' + cfg.pay_period_start_date, async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-15T20:00:00Z'));
      const list = buildPayPeriods(cfg, 'America/Los_Angeles');
      vi.useRealTimers();
      expect(list.length).toBeGreaterThan(0);
      for (const p of list) {
        for (let d = p.startDate; d <= p.endDate; d = addDays(d, 1)) {
          const r = (await db.query<{ s: string; e: string }>('SELECT period_start::text s, period_end::text e FROM public._pay_period_bounds($1,$2,$3)',
            [cfg.pay_period_type, cfg.pay_period_start_date, d])).rows[0];
          expect(r.s + '..' + r.e, d).toBe(p.startDate + '..' + p.endDate);
        }
      }
    });
  }
});
