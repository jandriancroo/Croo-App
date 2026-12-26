import { describe, expect, it } from 'vitest';
import { finishedSameWeekdayHistory, finishedSameWeekdayHistoryDisplay, addCalendarDays, calendarWeekday } from '../../supabase/functions/_shared/finishedSameWeekdayHistory';
import { isDateClosed } from '../../supabase/functions/_shared/storeClosures';

// Same formatting the app uses for store-local today (getTodayInTimezone), at a fixed instant.
const localDateAt = (instant: string, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));

const oldRule = (viewed: string) => [7, 14, 21, 28].map(d => addCalendarDays(viewed, -d));

describe('finishedSameWeekdayHistory', () => {
  it('viewed date in the future: Thu Dec 24 viewed Wed Dec 16 -> Dec 10, Dec 3, Nov 26, Nov 19', () => {
    expect(oldRule('2026-12-24')).toEqual(['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26']);
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-16'))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
  });

  it('viewed date in the past: Thu Dec 17 viewed Fri Dec 18 -> Dec 10, Dec 3, Nov 26, Nov 19', () => {
    expect(finishedSameWeekdayHistory('2026-12-17', '2026-12-18'))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
  });

  it('past viewed date keeps the old viewed-minus-7/14/21/28 list', () => {
    for (const viewed of ['2026-12-01', '2026-11-15', '2026-10-04']) {
      expect(finishedSameWeekdayHistory(viewed, '2026-12-16')).toEqual(oldRule(viewed));
    }
  });

  it('viewed date is today: today is partial, so it is excluded', () => {
    // Wed Dec 16 viewed on Wed Dec 16 -> prior Wednesdays
    expect(finishedSameWeekdayHistory('2026-12-16', '2026-12-16'))
      .toEqual(['2026-12-09', '2026-12-02', '2026-11-25', '2026-11-18']);
  });

  it('viewed weekday equals today\'s weekday in a later week: today excluded', () => {
    // Thu Dec 17 viewed on Thu Dec 17 (today) -> Dec 10 ...; on Fri Dec 18 Dec 17 has closed -> still Dec 10 ...
    expect(finishedSameWeekdayHistory('2026-12-17', '2026-12-17'))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
    // Thu Dec 24 viewed on Thu Dec 17: Dec 17 is today, partial -> excluded
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-17'))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
    // Thu Dec 24 viewed on Fri Dec 18: Dec 17 has closed -> included
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-18'))
      .toEqual(['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26']);
  });

  it('every returned day is closed, same weekday, and before the viewed date', () => {
    const today = '2026-12-16';
    for (let offset = -10; offset <= 21; offset++) {
      const viewed = addCalendarDays(today, offset);
      const days = finishedSameWeekdayHistory(viewed, today);
      expect(days).toHaveLength(4);
      for (const d of days) {
        expect(d < today).toBe(true);
        expect(d < viewed).toBe(true);
        expect(calendarWeekday(d)).toBe(calendarWeekday(viewed));
      }
    }
  });

  it('crosses month and year boundaries', () => {
    expect(finishedSameWeekdayHistory('2027-01-07', '2026-12-16'))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
  });

  it('store timezone near midnight: America/New_York vs America/Los_Angeles', () => {
    // 07:30 UTC on Fri Dec 18 = 02:30 Fri in New York, 23:30 Thu Dec 17 in Los Angeles.
    const instant = '2026-12-18T07:30:00Z';
    const nyToday = localDateAt(instant, 'America/New_York');
    const laToday = localDateAt(instant, 'America/Los_Angeles');
    expect(nyToday).toBe('2026-12-18');
    expect(laToday).toBe('2026-12-17');
    // Thu Dec 24: New York's Dec 17 has closed; Los Angeles's Dec 17 is still today.
    expect(finishedSameWeekdayHistory('2026-12-24', nyToday))
      .toEqual(['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26']);
    expect(finishedSameWeekdayHistory('2026-12-24', laToday))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
    // Thu Dec 17 itself: past in New York, today (partial) in Los Angeles; same 4 prior Thursdays.
    expect(finishedSameWeekdayHistory('2026-12-17', nyToday))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
    expect(finishedSameWeekdayHistory('2026-12-17', laToday))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
  });

  it('rejects malformed dates', () => {
    expect(() => finishedSameWeekdayHistory('2026-02-30', '2026-12-16')).toThrow();
    expect(() => finishedSameWeekdayHistory('12/16/2026', '2026-12-16')).toThrow();
  });
});

describe('finishedSameWeekdayHistory skips marked store closures (Jordan Dec 25)', () => {
  it('reaches back past a closed Thursday to get 4 open Thursdays', () => {
    const closed = (d: string) => d === '2026-12-10';
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-18', 4, closed))
      .toEqual(['2026-12-17', '2026-12-03', '2026-11-26', '2026-11-19']);
  });
  it('still never counts today or future days', () => {
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-16', 4, () => false))
      .toEqual(['2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19']);
  });
  it('returns fewer than 4 when the lookback is exhausted', () => {
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-18', 4, () => true)).toEqual([]);
  });
});

describe('finishedSameWeekdayHistoryDisplay keeps closed days in the popup list', () => {
  it('Fri Jan 8 2027 with Christmas closed lists Dec 25 Closed plus 4 open Fridays', () => {
    const closures = { oneOff: [], holidayKeys: ['christmas_day' as const] };
    const closed = (d: string) => isDateClosed(d, closures);
    expect(finishedSameWeekdayHistory('2027-01-08', '2026-12-26', 4, closed))
      .toEqual(['2026-12-18', '2026-12-11', '2026-12-04', '2026-11-27']);
    expect(finishedSameWeekdayHistoryDisplay('2027-01-08', '2026-12-26', 4, closed)).toEqual([
      { date: '2026-12-25', closed: true },
      { date: '2026-12-18', closed: false },
      { date: '2026-12-11', closed: false },
      { date: '2026-12-04', closed: false },
      { date: '2026-11-27', closed: false },
    ]);
  });

  it('open dates in the display list match the calculation list', () => {
    const closed = (d: string) => d === '2026-12-10' || d === '2026-11-26';
    const display = finishedSameWeekdayHistoryDisplay('2026-12-24', '2026-12-18', 4, closed);
    expect(display.filter(row => !row.closed).map(row => row.date))
      .toEqual(finishedSameWeekdayHistory('2026-12-24', '2026-12-18', 4, closed));
    expect(display.map(row => row.date)).toEqual([
      '2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19', '2026-11-12',
    ]);
  });

  it('without closures the display list is the same 4 open days', () => {
    expect(finishedSameWeekdayHistoryDisplay('2026-12-24', '2026-12-16')).toEqual([
      { date: '2026-12-10', closed: false },
      { date: '2026-12-03', closed: false },
      { date: '2026-11-26', closed: false },
      { date: '2026-11-19', closed: false },
    ]);
  });
});
