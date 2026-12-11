import { describe, expect, it } from 'vitest';
import {
  HOLIDAY_KEYS, NO_LABOR_PERCENT, STORE_CLOSED_LABEL, closureReason, easterSunday, formatLaborPercent,
  holidayDate, holidayLabel, holidayRule, isDateClosed, isHolidayKey,
} from './storeClosures';

describe('holidayDate — the 8 confirmed repeating holidays', () => {
  const expected: Record<number, Record<string, string>> = {
    2026: { new_years_day: '2026-01-01', easter_sunday: '2026-04-05', memorial_day: '2026-05-25', independence_day: '2026-07-04',
      labor_day: '2026-09-07', thanksgiving: '2026-11-26', christmas_eve: '2026-12-24', christmas_day: '2026-12-25' },
    2027: { new_years_day: '2027-01-01', easter_sunday: '2027-03-28', memorial_day: '2027-05-31', independence_day: '2027-07-04',
      labor_day: '2027-09-06', thanksgiving: '2027-11-25', christmas_eve: '2027-12-24', christmas_day: '2027-12-25' },
    2028: { new_years_day: '2028-01-01', easter_sunday: '2028-04-16', memorial_day: '2028-05-29', independence_day: '2028-07-04',
      labor_day: '2028-09-04', thanksgiving: '2028-11-23', christmas_eve: '2028-12-24', christmas_day: '2028-12-25' },
  };
  for (const [year, map] of Object.entries(expected)) {
    for (const key of HOLIDAY_KEYS) {
      it(`${key} ${year} = ${map[key]}`, () => expect(holidayDate(key, Number(year))).toBe(map[key]));
    }
  }

  it('Easter matches known dates across years', () => {
    const known: [number, string][] = [[2019, '2019-04-21'], [2024, '2024-03-31'], [2025, '2025-04-20'], [2029, '2029-04-01'],
      [2030, '2030-04-21'], [2038, '2038-04-25'], [2285, '2285-03-22']];
    for (const [y, d] of known) expect(easterSunday(y)).toBe(d);
  });

  it('Memorial Day is always the last Monday of May, Labor Day the first Monday of Sept, Thanksgiving the 4th Thursday of Nov', () => {
    for (let y = 2020; y <= 2060; y++) {
      const mem = new Date(`${holidayDate('memorial_day', y)}T00:00:00Z`);
      expect(mem.getUTCDay()).toBe(1); expect(mem.getUTCMonth()).toBe(4); expect(mem.getUTCDate()).toBeGreaterThan(24);
      const lab = new Date(`${holidayDate('labor_day', y)}T00:00:00Z`);
      expect(lab.getUTCDay()).toBe(1); expect(lab.getUTCMonth()).toBe(8); expect(lab.getUTCDate()).toBeLessThan(8);
      const tg = new Date(`${holidayDate('thanksgiving', y)}T00:00:00Z`);
      expect(tg.getUTCDay()).toBe(4); expect(tg.getUTCMonth()).toBe(10);
      expect(tg.getUTCDate()).toBeGreaterThanOrEqual(22); expect(tg.getUTCDate()).toBeLessThanOrEqual(28);
    }
  });

  it('labels and rules', () => {
    expect(HOLIDAY_KEYS).toHaveLength(8);
    expect(holidayLabel('thanksgiving')).toBe('Thanksgiving Day');
    expect(holidayRule('thanksgiving')).toBe('4th Thursday of November');
    expect(holidayLabel('new_years_day')).toBe("New Year's Day");
    expect(isHolidayKey('easter_sunday')).toBe(true);
    expect(isHolidayKey('halloween')).toBe(false);
  });
});

describe('isDateClosed / closureReason', () => {
  const closures = {
    oneOff: [{ closure_date: '2026-12-31', label: 'Remodel' }, { closure_date: '2027-02-02', label: null }],
    holidayKeys: ['thanksgiving', 'easter_sunday'] as const,
  };
  const c = { oneOff: closures.oneOff, holidayKeys: [...closures.holidayKeys] };

  it('open by default (nothing set)', () => {
    expect(isDateClosed('2026-11-26', { oneOff: [], holidayKeys: [] })).toBe(false);
    expect(isDateClosed('2026-11-26', null)).toBe(false);
  });
  it('ticked holidays close on their computed date each year', () => {
    expect(closureReason('2026-11-26', c)).toBe('Thanksgiving Day');
    expect(closureReason('2027-11-25', c)).toBe('Thanksgiving Day');
    expect(closureReason('2027-03-28', c)).toBe('Easter Sunday');
    expect(isDateClosed('2027-11-26', c)).toBe(false);
  });
  it('unticked holidays stay open', () => {
    expect(isDateClosed('2026-12-25', c)).toBe(false);
    expect(isDateClosed('2026-07-04', c)).toBe(false);
  });
  it('one-off dates use their note, else "Store Closed"', () => {
    expect(closureReason('2026-12-31', c)).toBe('Remodel');
    expect(closureReason('2027-02-02', c)).toBe(STORE_CLOSED_LABEL);
    expect(isDateClosed('2027-02-03', c)).toBe(false);
  });
  it('one-off wins over a holiday on the same day', () => {
    expect(closureReason('2026-11-26', { oneOff: [{ closure_date: '2026-11-26', label: '  ' }], holidayKeys: ['thanksgiving'] })).toBe(STORE_CLOSED_LABEL);
  });
  it('bad date strings are open', () => {
    expect(isDateClosed('11/26/2026', c)).toBe(false);
  });
});

describe('formatLaborPercent — closed day with no sales shows a dash', () => {
  it('no sales -> dash, never 0%, NaN% or Infinity%', () => {
    expect(formatLaborPercent(0, 0)).toBe(NO_LABOR_PERCENT);
    expect(formatLaborPercent(NaN, 0)).toBe('—');
    expect(formatLaborPercent(Infinity, 0)).toBe('—');
    expect(formatLaborPercent(125 / 0, 0)).toBe('—');
    expect(formatLaborPercent(0, null)).toBe('—');
    expect(formatLaborPercent(null, 500)).toBe('—');
    expect(formatLaborPercent(12, -5)).toBe('—');
  });
  it('normal day keeps the usual text', () => {
    expect(formatLaborPercent(23.456, 1000)).toBe('23.5%');
    expect(formatLaborPercent(0, 1000)).toBe('0.0%');
    expect(formatLaborPercent(23.456, 1000, 0)).toBe('23%');
  });
});
