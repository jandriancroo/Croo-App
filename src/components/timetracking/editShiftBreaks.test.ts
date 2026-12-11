import { describe, it, expect } from 'vitest';
import { collapseDuplicateBreaks, applyBreakPatch, removedLineBreakIds, keptBreakIds, duplicateCount } from './editShiftBreaks';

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

  it('saving with no removed lines deletes nothing', () => {
    expect(removedLineBreakIds(punches, [])).toEqual([]);
  });

  it('removing the collapsed line deletes all its ids', () => {
    expect(removedLineBreakIds(punches, collapseDuplicateBreaks(entries)).sort()).toEqual(['e1', 's1', 's2']);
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

  it('editing a collapsed line start expands to the original rows, only the first changed', () => {
    const out = applyBreakPatch(collapseDuplicateBreaks(entries), 0, { startTime: '13:40' });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 's1', startTime: '13:40', endTime: '' });
    expect(out[0].endId).toBeUndefined();
    expect(out[1]).toMatchObject({ id: 's2', endId: 'e1', startTime: '13:30', endTime: '14:02' });
    expect(out.every((b) => duplicateCount(b) === 0)).toBe(true);
    const kept = keptBreakIds(out);
    expect([...kept.startIds].sort()).toEqual(['s1', 's2']);
    expect([...kept.endIds]).toEqual(['e1']);
  });

  it('editing a collapsed line end also expands', () => {
    const out = applyBreakPatch(collapseDuplicateBreaks(entries), 0, { endTime: '14:10' });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 's1', endTime: '14:10' });
    expect(out[1]).toMatchObject({ id: 's2', endId: 'e1', endTime: '14:02' });
  });

  it('a type-only edit keeps the line collapsed', () => {
    const out = applyBreakPatch(collapseDuplicateBreaks(entries), 0, { type: 'paid' });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: 'paid', dupStartIds: ['s2'] });
  });
});
