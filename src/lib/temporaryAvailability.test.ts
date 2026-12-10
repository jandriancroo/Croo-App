import { describe, expect, it } from 'vitest';
import {
  blockTiming, blocksOverlap, countActiveAndUpcoming, formatBlockRange, isFullIsoDate, scheduleBlockedLabel,
  formatBlockWindows, normalizeBlockWindows, sortBlocks, temporaryBlockSaveError, toScheduleAvailabilityRequest, validateTemporaryBlock,
} from './temporaryAvailability';

const spring = { id: 'a', user_id: 'u', name: 'Spring Break', start_date: '2027-03-15', end_date: '2027-03-19' };
const summer = { id: 'b', user_id: 'u', name: 'Summer Break', start_date: '2027-06-14', end_date: '2027-08-20' };

describe('temporary availability: dates are always full dates', () => {
  it.each(['2027-03-15', '2000-01-01', '2099-12-31', '2028-02-29'])('accepts %s', (d) => expect(isFullIsoDate(d)).toBe(true));
  it.each(['03-15', '3/15', '2027-3-15', '2027-02-30', '2027-13-01', '0027-03-15', '2100-01-01', '', null, undefined])(
    'rejects %s (month/day only, impossible, or implausible year)', (d) => expect(isFullIsoDate(d as any)).toBe(false));
});

describe('temporary availability: validation (same rules as the database)', () => {
  it('needs a name', () => {
    expect(validateTemporaryBlock({ name: '  ', start_date: '2027-03-15', end_date: '2027-03-19' }, [])).toMatch(/name/i);
    expect(validateTemporaryBlock({ name: 'x'.repeat(61), start_date: '2027-03-15', end_date: '2027-03-19' }, [])).toMatch(/61/);
  });
  it('needs full start and end dates', () => {
    expect(validateTemporaryBlock({ name: 'Trip', start_date: '', end_date: '2027-03-19' }, [])).toMatch(/start date/i);
    expect(validateTemporaryBlock({ name: 'Trip', start_date: '2027-03-15', end_date: '03-19' }, [])).toMatch(/end date/i);
  });
  it('end must be on or after start; a one-day block is fine', () => {
    expect(validateTemporaryBlock({ name: 'Trip', start_date: '2027-03-19', end_date: '2027-03-15' }, [])).toMatch(/on or after/);
    expect(validateTemporaryBlock({ name: 'Wedding', start_date: '2027-06-05', end_date: '2027-06-05' }, [])).toBeNull();
  });
  it('refuses overlap with another block (inclusive), naming it with its year', () => {
    expect(validateTemporaryBlock({ name: 'Trip', start_date: '2027-03-19', end_date: '2027-03-22' }, [spring, summer]))
      .toBe('Overlaps Spring Break (Mar 15, 2027 – Mar 19, 2027)');
    expect(validateTemporaryBlock({ name: 'All', start_date: '2027-01-01', end_date: '2027-12-31' }, [spring])).toMatch(/Spring Break/);
  });
  it('allows back-to-back blocks, the same dates in another year, and editing a block over itself', () => {
    expect(validateTemporaryBlock({ name: 'Trip', start_date: '2027-03-20', end_date: '2027-03-22' }, [spring])).toBeNull();
    expect(validateTemporaryBlock({ name: 'Spring Break', start_date: '2028-03-15', end_date: '2028-03-19' }, [spring])).toBeNull();
    expect(validateTemporaryBlock({ id: 'a', name: 'Spring Break', start_date: '2027-03-14', end_date: '2027-03-20' }, [spring, summer])).toBeNull();
  });
  it('blocksOverlap is inclusive on both ends', () => {
    expect(blocksOverlap(spring, { start_date: '2027-03-19', end_date: '2027-03-19' })).toBe(true);
    expect(blocksOverlap(spring, { start_date: '2027-03-20', end_date: '2027-03-21' })).toBe(false);
  });
});

describe('temporary availability: tab badge, timing and display', () => {
  const today = '2027-03-17';
  it('badge counts active and upcoming blocks, not past ones', () => {
    const past = { start_date: '2027-01-04', end_date: '2027-01-08' };
    expect(countActiveAndUpcoming([past, spring, summer], today)).toBe(2);
    expect(blockTiming(past, today)).toBe('past');
    expect(blockTiming(spring, today)).toBe('active');
    expect(blockTiming(summer, today)).toBe('upcoming');
    expect(blockTiming(spring, '2027-03-19')).toBe('active'); // last day still counts
  });
  it('formats with the year and sorts by start', () => {
    expect(formatBlockRange('2027-03-15', '2027-03-19')).toBe('Mar 15, 2027 – Mar 19, 2027');
    expect(formatBlockRange('2027-06-05', '2027-06-05')).toBe('Jun 5, 2027');
    expect(sortBlocks([summer, spring]).map((b) => b.id)).toEqual(['a', 'b']);
  });
  it('maps to the schedule time-off shape (approved, multi-day, all day) labeled Availability', () => {
    const r = toScheduleAvailabilityRequest(spring);
    expect(r).toMatchObject({ id: 'temp-availability-a', user_id: 'u', request_type: 'temporary_availability', time_scope: 'multi_day',
      status: 'approved', start_date: '2027-03-15', end_date: '2027-03-19', start_time: null, end_time: null, notes: 'Spring Break' });
    expect(scheduleBlockedLabel(r)).toBe('Availability');
    expect(scheduleBlockedLabel({ request_type: 'unpaid' })).toBe('Time Off');
  });
  it('turns database errors into plain messages', () => {
    expect(temporaryBlockSaveError({ code: '23P01', message: 'Overlaps "Spring Break" (2027-03-15 to 2027-03-19)' })).toMatch(/Spring Break/);
    expect(temporaryBlockSaveError({ code: '42501' })).toMatch(/permission/);
    expect(temporaryBlockSaveError({ code: 'PGRST116' })).toMatch(/already removed or you can't/);
    expect(temporaryBlockSaveError({ code: 'XX000' })).toBe("Couldn't save the block");
  });
});

describe('windows: overlap rules (mirror of the database trigger)', () => {
  const off = { available: false, blocks: [] as { start: string; end: string }[] };
  const day = (...w: Array<[string, string]>) => ({ available: true, blocks: w.map(([start, end]) => ({ start, end })) });
  // 2027-03-15 is a Monday.
  const b = (start_date: string, end_date: string, weekly_windows?: any) => ({ start_date, end_date, weekly_windows });
  const monAm = { monday: day(['08:00', '12:00']) };

  it('no date overlap: never a clash, windows or not', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-19'), b('2027-03-20', '2027-03-25'))).toBe(false);
    expect(blocksOverlap(b('2027-03-15', '2027-03-19', monAm), b('2027-03-20', '2027-03-25', monAm))).toBe(false);
  });
  it('same day, non-intersecting times: allowed (touching times too)', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-19', monAm), b('2027-03-15', '2027-03-19', { monday: day(['17:00', '21:00']) }))).toBe(false);
    expect(blocksOverlap(b('2027-03-15', '2027-03-19', monAm), b('2027-03-15', '2027-03-19', { monday: day(['12:00', '13:00']) }))).toBe(false);
  });
  it('same day, intersecting times: refused', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-19', monAm), b('2027-03-15', '2027-03-22', { monday: day(['11:00', '14:00']) }))).toBe(true);
  });
  it('full-day vs partial: refused, either way round, whenever the dates overlap', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-19'), b('2027-03-18', '2027-03-25', monAm))).toBe(true);
    expect(blocksOverlap(b('2027-03-18', '2027-03-25', monAm), b('2027-03-15', '2027-03-19', null))).toBe(true);
    expect(blocksOverlap(b('2027-03-15', '2027-03-19'), b('2027-03-15', '2027-03-15', { monday: off }))).toBe(true);
  });
  it('different weekdays: allowed', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-26', monAm), b('2027-03-15', '2027-03-26', { tuesday: day(['08:00', '12:00']) }))).toBe(false);
    expect(blocksOverlap(b('2027-03-15', '2027-03-26', { monday: off }), b('2027-03-15', '2027-03-26', { tuesday: off }))).toBe(false);
  });
  it('a day switched off intersects any window the same weekday', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-26', { monday: off }), b('2027-03-15', '2027-03-26', monAm))).toBe(true);
  });
  it('only weekdays inside the shared dates count', () => {
    expect(blocksOverlap(b('2027-03-15', '2027-03-17', monAm), b('2027-03-16', '2027-03-19', monAm))).toBe(false);
    expect(blocksOverlap(b('2027-03-15', '2027-03-17', monAm), b('2027-03-12', '2027-03-16', monAm))).toBe(true);
  });
  it('windows that restrict nothing count as full days', () => {
    expect(normalizeBlockWindows({ monday: day() })).toBeNull();
    expect(blocksOverlap(b('2027-03-15', '2027-03-19', { monday: day() }), b('2027-03-15', '2027-03-19', monAm))).toBe(true);
  });
  it('validateTemporaryBlock allows an intersecting-free partial block and names an intersecting one', () => {
    const saved = [{ id: 's', name: 'Mon mornings', start_date: '2027-03-15', end_date: '2027-03-19', weekly_windows: monAm }];
    expect(validateTemporaryBlock({ name: 'Eve', start_date: '2027-03-15', end_date: '2027-03-19', weekly_windows: { monday: day(['17:00', '21:00']) } }, saved)).toBeNull();
    expect(validateTemporaryBlock({ name: 'Clash', start_date: '2027-03-15', end_date: '2027-03-19', weekly_windows: { monday: day(['11:00', '13:00']) } }, saved)).toBe('Overlaps Mon mornings (Mar 15, 2027 – Mar 19, 2027)');
    expect(validateTemporaryBlock({ name: 'Full', start_date: '2027-03-19', end_date: '2027-03-20' }, saved)).toContain('Overlaps Mon mornings');
  });
  it('validateTemporaryBlock: windows must restrict something and be complete', () => {
    expect(validateTemporaryBlock({ name: 'x', start_date: '2027-03-15', end_date: '2027-03-19', weekly_windows: { monday: day() } }, [])).toMatch(/Pick at least one day or time/);
    expect(validateTemporaryBlock({ name: 'x', start_date: '2027-03-15', end_date: '2027-03-19', weekly_windows: { monday: day(['', '09:00']) } }, [])).toMatch(/Mon: fill in both times/);
  });
  it('summary text: full days is null, windows read as a short list', () => {
    expect(formatBlockWindows(null)).toBeNull();
    expect(formatBlockWindows({ monday: day(['08:00', '12:00']), tuesday: off, wednesday: day(['09:30', '10:00'], ['17:00', '21:00']) }))
      .toBe('Mon 8 AM–12 PM · Tue all day · Wed 9:30 AM–10 AM, 5 PM–9 PM');
  });
});
