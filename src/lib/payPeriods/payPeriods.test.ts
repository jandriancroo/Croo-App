import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildPayPeriods, getStorePayPeriod } from './payPeriods';

const LA = 'America/Los_Angeles';

// Live settings (read-only DB check, Dec 11, 2026)
const PALM_SPRINGS = { pay_period_type: 'biweekly', pay_period_start_date: '2025-12-08' };
const PALM_DESERT = { pay_period_type: 'biweekly', pay_period_start_date: '2025-12-08' };
const GEORGETOWN = { pay_period_type: 'biweekly', pay_period_start_date: '2026-07-19' };
const NO_ANCHOR = { pay_period_type: 'biweekly', pay_period_start_date: null };

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const range = (cfg: any, offset = 0, tz = LA) => {
  const p = getStorePayPeriod(cfg, tz, offset);
  return `${p.startStr}..${p.endStr}`;
};

describe('pay periods: My Timecard uses the Time Tracking source of truth', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Palm Springs on Fri Dec 11, 2026 is Dec 7 - Dec 20 (not the old hardcoded Nov 30 - Dec 13)', () => {
    at('2026-12-11T18:30:00Z'); // 10:30 AM PT
    expect(range(PALM_SPRINGS)).toBe('2026-12-07..2026-12-20');
    expect(range(PALM_SPRINGS, -1)).toBe('2026-11-23..2026-12-06');
    expect(range(PALM_SPRINGS, -2)).toBe('2026-11-09..2026-11-22');
    expect(range(PALM_SPRINGS, -3)).toBe('2026-10-26..2026-11-08');
  });

  it('Palm Desert (same anchor) matches Palm Springs', () => {
    at('2026-12-11T18:30:00Z');
    expect(range(PALM_DESERT)).toBe('2026-12-07..2026-12-20');
  });

  it('Georgetown (Sunday anchor 2026-07-19) is Dec 6 - Dec 19', () => {
    at('2026-12-11T18:30:00Z');
    expect(range(GEORGETOWN)).toBe('2026-12-06..2026-12-19');
    expect(range(GEORGETOWN, -1)).toBe('2026-11-22..2026-12-05');
  });

  it('stores with no start date keep the default anchor 2025-11-03 (Nov 30 - Dec 13), same as Time Tracking', () => {
    at('2026-12-11T18:30:00Z');
    expect(range(NO_ANCHOR)).toBe('2026-11-30..2026-12-13');
    expect(range(null)).toBe('2026-11-30..2026-12-13');
    expect(range({ pay_period_type: null, pay_period_start_date: null })).toBe('2026-11-30..2026-12-13');
  });

  it('current period always equals the first entry of the Time Tracking list, for every store config', () => {
    for (const day of ['2026-12-07T08:00:00Z', '2026-12-11T18:30:00Z', '2026-12-20T23:00:00Z', '2026-12-21T08:30:00Z', '2026-03-09T10:00:00Z', '2026-11-02T10:00:00Z']) {
      at(day);
      for (const cfg of [PALM_SPRINGS, GEORGETOWN, NO_ANCHOR, { pay_period_type: 'weekly', pay_period_start_date: '2025-12-08' }, { pay_period_type: 'semimonthly', pay_period_start_date: null }, { pay_period_type: 'monthly', pay_period_start_date: null }]) {
        for (const tz of [LA, 'America/New_York', 'Pacific/Honolulu']) {
          const list = buildPayPeriods(cfg, tz);
          if (list.length === 0) continue; // today before the store's anchor: Time Tracking lists nothing
          const cur = getStorePayPeriod(cfg, tz, 0);
          expect(`${cur.startStr}..${cur.endStr}`).toBe(`${list[0].startDate}..${list[0].endDate}`);
          if (list[1]) {
            const prev = getStorePayPeriod(cfg, tz, -1);
            expect(`${prev.startStr}..${prev.endStr}`).toBe(`${list[1].startDate}..${list[1].endDate}`);
          }
        }
      }
    }
  });

  it('period boundaries: last day of a period stays in it, next day starts the next one (store timezone)', () => {
    at('2026-12-21T07:30:00Z'); // Dec 20, 11:30 PM PT
    expect(range(PALM_SPRINGS)).toBe('2026-12-07..2026-12-20');
    at('2026-12-21T08:30:00Z'); // Dec 21, 12:30 AM PT
    expect(range(PALM_SPRINGS)).toBe('2026-12-21..2027-01-03');
    at('2026-12-07T08:30:00Z'); // Dec 7, 12:30 AM PT
    expect(range(PALM_SPRINGS)).toBe('2026-12-07..2026-12-20');
  });

  it('positive offsets never go into the future', () => {
    at('2026-12-11T18:30:00Z');
    expect(range(PALM_SPRINGS, 1)).toBe('2026-12-07..2026-12-20');
  });

  it('weekly stores use 7-day periods from their anchor', () => {
    at('2026-12-11T18:30:00Z');
    const weekly = { pay_period_type: 'weekly', pay_period_start_date: '2025-12-08' };
    expect(range(weekly)).toBe('2026-12-07..2026-12-13');
    expect(range(weekly, -1)).toBe('2026-11-30..2026-12-06');
  });

  it('semi-monthly and monthly stores', () => {
    at('2026-12-11T18:30:00Z');
    expect(range({ pay_period_type: 'semimonthly', pay_period_start_date: null })).toBe('2026-12-01..2026-12-15');
    expect(range({ pay_period_type: 'semimonthly', pay_period_start_date: null }, -1)).toBe('2026-11-16..2026-11-30');
    expect(range({ pay_period_type: 'monthly', pay_period_start_date: null })).toBe('2026-12-01..2026-12-31');
    expect(range({ pay_period_type: 'monthly', pay_period_start_date: null }, -1)).toBe('2026-11-01..2026-11-30');
  });

  it('paging back past the listed history keeps stepping correctly', () => {
    at('2026-12-11T18:30:00Z');
    // semi-monthly lists ~4 months; go back 10 steps
    expect(range({ pay_period_type: 'semimonthly', pay_period_start_date: null }, -10)).toBe('2026-07-01..2026-07-15');
    expect(range({ pay_period_type: 'monthly', pay_period_start_date: null }, -8)).toBe('2026-04-01..2026-04-30');
    // biweekly: before the anchor
    const list = buildPayPeriods(PALM_SPRINGS, LA);
    const beforeAnchor = getStorePayPeriod(PALM_SPRINGS, LA, -list.length);
    expect(beforeAnchor.startStr).toBe('2025-11-24');
    expect(beforeAnchor.endStr).toBe('2025-12-07');
  });

  it('DST change days do not shift the dates', () => {
    at('2026-03-10T19:00:00Z');
    expect(range(PALM_SPRINGS)).toBe('2026-03-02..2026-03-15');
    at('2026-11-03T20:00:00Z');
    expect(range(PALM_SPRINGS)).toBe('2026-10-26..2026-11-08');
  });
});
