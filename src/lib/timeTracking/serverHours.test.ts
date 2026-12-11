import { describe, it, expect } from 'vitest';
import { buildShiftHoursMap, dayServerHours, cardServerHours, sumServerHours, headerHoursSuffix, posLaborNote, formatHours, buildEstimatedSet, dayHasEstimatedEnd, approvalTallyByDate } from './serverHours';

let clock = Date.parse('2026-12-08T16:00:00Z');
const at = () => new Date((clock += 3600_000)).toISOString();
const ci = (id: string, t = at()) => ({ id, punch_type: 'clock_in', punch_time: t });
const co = (id: string, t = at()) => ({ id, punch_type: 'clock_out', punch_time: t });
const bs = (id: string, t = at()) => ({ id, punch_type: 'break_start', punch_time: t });

describe('server hours map', () => {
  it('keys paid_hours by clock_in_punch_id; resolved-to-zero shifts count 0 like payroll', () => {
    const m = buildShiftHoursMap([
      { clock_in_punch_id: 'a', paid_hours: '5.5948' },
      { clock_in_punch_id: 'b', paid_hours: 7.9505, resolved_zero: true },
    ]);
    expect(m.get('a')).toBeCloseTo(5.5948, 4);
    expect(m.get('b')).toBe(0);
  });

  it('a day = sum of its clock-ins the server knows; duplicate break punches do not matter', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 5.5948 }, { clock_in_punch_id: 'c', paid_hours: 2 }]);
    expect(dayServerHours([ci('a'), bs('x'), bs('y'), co('o1'), ci('c')], m)).toBeCloseTo(7.5948, 4);
    expect(formatHours(dayServerHours([ci('a'), bs('x'), bs('y')], m), 2)).toBe('5.59');
  });

  it('not loaded or unknown shift -> null (dash), never a browser number', () => {
    expect(dayServerHours([ci('a')], null)).toBeNull();
    expect(dayServerHours([ci('zzz')], new Map())).toBeNull();
    expect(formatHours(null)).toBe('—');
  });

  it('card and week totals add complete days; any incomplete day dashes the total (Fix E)', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 5 }, { clock_in_punch_id: 'b', paid_hours: 3 }]);
    expect(cardServerHours({ d1: [ci('a')], d2: [ci('b')] }, m)).toBe(8);
    expect(cardServerHours({ d1: [ci('a')], d2: [ci('b')], d3: [ci('q')] }, m)).toBeNull();
    expect(cardServerHours({ d1: [ci('a')] }, null)).toBeNull();
    expect(sumServerHours([null, null])).toBeNull();
    expect(sumServerHours([5, undefined, 3])).toBe(8);
    expect(sumServerHours([5, null, 3])).toBeNull();
  });

  it('Fix E: a day with one of two shifts missing shows a dash, not a partial sum', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 4 }]);
    expect(dayServerHours([ci('a'), co('o1'), ci('b'), co('o2')], m)).toBeNull();
  });

  it('Fix E: a repeat Clock In tap the server ignores does not make the day incomplete', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 6 }]);
    const t0 = Date.parse('2026-12-09T16:00:00Z');
    const day = [ci('a', new Date(t0).toISOString()), ci('a2', new Date(t0 + 4 * 60_000).toISOString()), co('o', new Date(t0 + 6 * 3600_000).toISOString())];
    expect(dayServerHours(day, m)).toBe(6);
  });

  it('Fix E: a day with no shift start adds nothing to totals', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 6 }]);
    expect(dayServerHours([bs('x')], m)).toBeUndefined();
    expect(cardServerHours({ d1: [ci('a')], d2: [bs('y')] }, m)).toBe(6);
  });
});

describe('header label', () => {
  it('says "period total" only when a filter is on', () => {
    expect(headerHoursSuffix({ employee: 'all', day: 'all', flag: 'all' })).toBeNull();
    expect(headerHoursSuffix({ employee: 'all', day: '2026-12-04', flag: 'all' })).toBe('period total');
    expect(headerHoursSuffix({ employee: 'u1', day: 'all', flag: 'all' })).toBe('period total');
    expect(headerHoursSuffix({ employee: 'all', day: 'all', flag: 'flagged' })).toBe('period total');
  });
});

describe('POS labor note', () => {
  it('shows for Toast/Aloha stores, not for time-clock stores', () => {
    expect(posLaborNote('punch_clock')).toBeNull();
    expect(posLaborNote(null)).toBeNull();
    expect(posLaborNote('toast')).toBe('Hours for this store come from Toast (see Labor)');
    expect(posLaborNote('aloha')).toBe('Hours for this store come from Aloha (see Labor)');
  });
});

describe('Fix C: Estimated label (display only)', () => {
  it('flags days whose shift end is a server estimate; hours are unchanged', () => {
    const rows = [
      { clock_in_punch_id: 'a', paid_hours: 6, estimated: true },
      { clock_in_punch_id: 'b', paid_hours: 4, estimated: false },
      { clock_in_punch_id: 'z', paid_hours: 0, estimated: true, resolved_zero: true },
    ];
    const est = buildEstimatedSet(rows);
    expect(dayHasEstimatedEnd([ci('a')], est)).toBe(true);
    expect(dayHasEstimatedEnd([ci('b')], est)).toBe(false);
    expect(dayHasEstimatedEnd([ci('z')], est)).toBe(false);
    expect(dayHasEstimatedEnd([ci('a')], null)).toBe(false);
    expect(dayServerHours([ci('a')], buildShiftHoursMap(rows))).toBe(6);
  });
});

describe('Fix I: approval counts come from the server shift list', () => {
  it('one count per server shift (zero-hour included), approved only when the whole day is approved', () => {
    const a = { ...ci('a'), approved_at: 'x' };
    const aOut = { ...co('ao'), approved_at: 'x' };
    const b = { ...ci('b'), approved_at: 'x' };
    const bOut = co('bo'); // not approved
    const tally = approvalTallyByDate(
      [
        { clock_in_punch_id: 'a', business_date: '2026-12-08' },
        { clock_in_punch_id: 'b', business_date: '2026-12-08' },
        { clock_in_punch_id: 'zero', business_date: '2026-12-09' }, // 0 h shift still counts
      ],
      [[a, aOut], [b, bOut], [ci('zero')]],
    );
    expect(tally.get('2026-12-08')).toEqual({ total: 2, approved: 1 });
    expect(tally.get('2026-12-09')).toEqual({ total: 1, approved: 0 });
  });
});
