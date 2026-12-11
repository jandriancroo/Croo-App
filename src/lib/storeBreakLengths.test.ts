import { describe, expect, it } from 'vitest';
import { storeBreakMinutes, storeBreakNotes } from './storeBreakLengths';

describe('storeBreakMinutes / storeBreakNotes (mobile schedule EditPunchDialog)', () => {
  it('falls back to 30 min meal / 10 min rest when the store has no rules row', () => {
    expect(storeBreakMinutes('unpaid', null)).toBe(30);
    expect(storeBreakMinutes('paid', null)).toBe(10);
    expect(storeBreakMinutes('unpaid', undefined)).toBe(30);
    expect(storeBreakMinutes('paid', undefined)).toBe(10);
    expect(storeBreakNotes('unpaid', null)).toBe('30 minute unpaid break');
    expect(storeBreakNotes('paid', null)).toBe('10 minute paid break');
  });

  it('falls back to 30 / 10 when the store lengths are blank', () => {
    const rules = { meal_break_duration: null, rest_break_duration: null };
    expect(storeBreakMinutes('unpaid', rules)).toBe(30);
    expect(storeBreakMinutes('paid', rules)).toBe(10);
    expect(storeBreakNotes('unpaid', rules)).toBe('30 minute unpaid break');
    expect(storeBreakNotes('paid', rules)).toBe('10 minute paid break');
  });

  it('keeps today\'s notes for a store set to 30 / 10', () => {
    const rules = { meal_break_duration: 30, rest_break_duration: 10 };
    expect(storeBreakNotes('unpaid', rules)).toBe('30 minute unpaid break');
    expect(storeBreakNotes('paid', rules)).toBe('10 minute paid break');
  });

  it('respects a custom store meal length (20) and rest length (15) for minimum and notes', () => {
    const rules = { meal_break_duration: 20, rest_break_duration: 15 };
    expect(storeBreakMinutes('unpaid', rules)).toBe(20);
    expect(storeBreakMinutes('paid', rules)).toBe(15);
    // A 20-minute meal break is allowed at a 20-minute store (would have failed the old fixed 30).
    expect(20 >= storeBreakMinutes('unpaid', rules)).toBe(true);
    expect(19 >= storeBreakMinutes('unpaid', rules)).toBe(false);
    expect(storeBreakNotes('unpaid', rules)).toBe('20 minute unpaid break');
    expect(storeBreakNotes('paid', rules)).toBe('15 minute paid break');
  });

  it('treats zero or invalid lengths as unset', () => {
    expect(storeBreakMinutes('unpaid', { meal_break_duration: 0 })).toBe(30);
    expect(storeBreakMinutes('paid', { rest_break_duration: 0 })).toBe(10);
    expect(storeBreakMinutes('paid', { rest_break_duration: Number.NaN })).toBe(10);
  });
});
