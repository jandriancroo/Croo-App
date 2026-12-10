import { describe, it, expect } from 'vitest';
import { buildShiftHoursMap, dayServerHours, cardServerHours, sumServerHours, headerHoursSuffix, posLaborNote, formatHours } from './serverHours';

const ci = (id: string) => ({ id, punch_type: 'clock_in' });
const bs = (id: string) => ({ id, punch_type: 'break_start' });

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
    expect(dayServerHours([ci('a'), bs('x'), bs('y'), ci('c')], m)).toBeCloseTo(7.5948, 4);
    expect(formatHours(dayServerHours([ci('a'), bs('x'), bs('y')], m), 2)).toBe('5.59');
  });

  it('not loaded or unknown shift -> null (dash), never a browser number', () => {
    expect(dayServerHours([ci('a')], null)).toBeNull();
    expect(dayServerHours([ci('zzz')], new Map())).toBeNull();
    expect(formatHours(null)).toBe('—');
  });

  it('card and week totals sum known days only', () => {
    const m = buildShiftHoursMap([{ clock_in_punch_id: 'a', paid_hours: 5 }, { clock_in_punch_id: 'b', paid_hours: 3 }]);
    expect(cardServerHours({ d1: [ci('a')], d2: [ci('b')], d3: [ci('q')] }, m)).toBe(8);
    expect(cardServerHours({ d1: [ci('a')] }, null)).toBeNull();
    expect(sumServerHours([null, null])).toBeNull();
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
