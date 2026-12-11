import { describe, it, expect } from 'vitest';
import { paddedRange, shiftDateStr } from './useLaborShiftHours';

describe('Fix L: period-edge padding for server shift hours', () => {
  it('asks the server for one extra day on each side of the period', () => {
    expect(paddedRange('2026-12-01', '2026-12-15')).toEqual({ start: '2026-11-30', end: '2026-12-16' });
  });
  it('crosses month and year ends correctly', () => {
    expect(shiftDateStr('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftDateStr('2026-12-31', 1)).toBe('2027-01-01');
  });
});
