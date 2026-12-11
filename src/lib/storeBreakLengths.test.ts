import { describe, expect, it } from 'vitest';
import { storeBreakMinutes, storeBreakNotes, storeBreakNoteMap, isUnpaidBreakNote, breakMinutesFromNote } from './storeBreakLengths';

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

describe('storeBreakNoteMap (writers: Quick Punch dialogs, Edit Shift save)', () => {
  it('30/10 store and missing rules stamp the exact legacy notes', () => {
    const legacy = { unpaid: '30 minute unpaid break', paid: '10 minute paid break' };
    expect(storeBreakNoteMap(null)).toEqual(legacy);
    expect(storeBreakNoteMap(undefined)).toEqual(legacy);
    expect(storeBreakNoteMap({ meal_break_duration: null, rest_break_duration: null })).toEqual(legacy);
    expect(storeBreakNoteMap({ meal_break_duration: 30, rest_break_duration: 10 })).toEqual(legacy);
  });

  it.each([
    [20, 10, '20 minute unpaid break', '10 minute paid break'],
    [45, 15, '45 minute unpaid break', '15 minute paid break'],
  ])('store %i/%i stamps its own lengths', (meal, rest, unpaid, paid) => {
    expect(storeBreakNoteMap({ meal_break_duration: meal, rest_break_duration: rest })).toEqual({ unpaid, paid });
  });
});

describe('isUnpaidBreakNote (readers: payroll, wallet, tips)', () => {
  it('matches exactly what the old notes.includes("30 minute") check matched for every legacy note', () => {
    const legacyNotes = [
      '30 minute unpaid break', '10 minute paid break', '30 minute paid break', 'unpaid break', 'meal break',
      'Manual entry by manager', '', null, undefined, 'Break: 30 minute lunch', '15 minute paid break',
    ];
    for (const n of legacyNotes) {
      expect(isUnpaidBreakNote(n)).toBe(!!n?.includes('30 minute'));
    }
  });

  it('also recognises a custom store meal length (20 and 45) as an unpaid break', () => {
    expect(isUnpaidBreakNote('20 minute unpaid break')).toBe(true);
    expect(isUnpaidBreakNote('45 minute unpaid break')).toBe(true);
    expect(isUnpaidBreakNote(storeBreakNotes('unpaid', { meal_break_duration: 20 }))).toBe(true);
    expect(isUnpaidBreakNote(storeBreakNotes('unpaid', { meal_break_duration: 45 }))).toBe(true);
  });

  it('never treats a rest (paid) note of any length as unpaid, and missing rules give the legacy 30 note', () => {
    expect(isUnpaidBreakNote('15 minute paid break')).toBe(false);
    expect(isUnpaidBreakNote(storeBreakNotes('paid', { rest_break_duration: 15 }))).toBe(false);
    expect(isUnpaidBreakNote(storeBreakNotes('unpaid', null))).toBe(true);
    expect(isUnpaidBreakNote(storeBreakNotes('paid', null))).toBe(false);
  });
});

describe('breakMinutesFromNote (BreakOverlay countdown)', () => {
  it('legacy notes give the same 30 / 10 as before', () => {
    expect(breakMinutesFromNote('30 minute unpaid break')).toBe(30);
    expect(breakMinutesFromNote('10 minute paid break')).toBe(10);
    expect(breakMinutesFromNote(null)).toBe(10);
    expect(breakMinutesFromNote('unpaid break')).toBe(10);
    expect(breakMinutesFromNote('Manual entry by manager')).toBe(10);
  });

  it('reads a custom store length from the note', () => {
    expect(breakMinutesFromNote('20 minute unpaid break')).toBe(20);
    expect(breakMinutesFromNote('45 minute unpaid break')).toBe(45);
    expect(breakMinutesFromNote('15 minute paid break')).toBe(15);
  });
});
