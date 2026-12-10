import { describe, it, expect } from 'vitest';
import { collapseDuplicateBreaks, breakIdsToDelete, duplicateCount } from './editShiftBreaks';

// Denise-style double tap: two break_starts in the same minute; pairing gives the end to the last one.
const punches = [
  { id: 'in', punch_type: 'clock_in' },
  { id: 's1', punch_type: 'break_start' },
  { id: 's2', punch_type: 'break_start' },
  { id: 'e1', punch_type: 'break_end' },
  { id: 'out', punch_type: 'clock_out' },
];
const entries = [
  { id: 's1', startTime: '13:30', endTime: '', type: 'unpaid' as const },
  { id: 's2', endId: 'e1', startTime: '13:30', endTime: '14:02', type: 'unpaid' as const },
];

describe('Edit Shift duplicate break collapse', () => {
  it('shows one line carrying all ids', () => {
    const lines = collapseDuplicateBreaks(entries);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 's1', endId: 'e1', endTime: '14:02', dupStartIds: ['s2'] });
    expect(duplicateCount(lines[0])).toBe(1);
  });

  it('saving with no changes deletes nothing', () => {
    expect(breakIdsToDelete(punches, collapseDuplicateBreaks(entries))).toEqual([]);
  });

  it('removing the collapsed line deletes all its ids', () => {
    expect(breakIdsToDelete(punches, []).sort()).toEqual(['e1', 's1', 's2']);
  });

  it('identical rows (same start, end, type) collapse; different breaks do not', () => {
    const lines = collapseDuplicateBreaks([
      { id: 'a', endId: 'ae', startTime: '12:00', endTime: '12:30', type: 'unpaid' },
      { id: 'b', endId: 'be', startTime: '12:00', endTime: '12:30', type: 'unpaid' },
      { id: 'c', endId: 'ce', startTime: '15:00', endTime: '15:10', type: 'paid' },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ id: 'a', endId: 'ae', dupStartIds: ['b'], dupEndIds: ['be'] });
  });
});
