import { describe, it, expect, vi } from 'vitest';
import {
  laborRulesFromRow,
  laborRulesFromDeviceRow,
  resolvePunchClockLaborRules,
} from './punchClockClockInRules';
import { storeBreakMinutes } from './storeBreakLengths';

const fullRow = {
  allow_unscheduled_clock_in: false,
  allow_early_clock_in: true,
  early_clock_in_minutes: 3,
  meal_break_duration: 20,
  rest_break_duration: 10,
};

describe('punch clock labor rules loading', () => {
  it('direct row (manager / signed-in user) maps exactly as before', async () => {
    const fetchDeviceRules = vi.fn();
    const r = await resolvePunchClockLaborRules({ directRow: fullRow, paired: false, locationId: 'l1', fetchDeviceRules });
    expect(r).toEqual(fullRow);
    expect(fetchDeviceRules).not.toHaveBeenCalled();
  });

  it('direct row wins even on a paired tablet', async () => {
    const fetchDeviceRules = vi.fn();
    const r = await resolvePunchClockLaborRules({ directRow: fullRow, paired: true, locationId: 'l1', fetchDeviceRules });
    expect(r).toEqual(fullRow);
    expect(fetchDeviceRules).not.toHaveBeenCalled();
  });

  it('no row and not paired: unchanged (rules stay unloaded)', async () => {
    const fetchDeviceRules = vi.fn();
    const r = await resolvePunchClockLaborRules({ directRow: null, paired: false, locationId: 'l1', fetchDeviceRules });
    expect(r).toBeNull();
    expect(fetchDeviceRules).not.toHaveBeenCalled();
  });

  it('paired tablet with no row: gets the saved early clock-in, other fields stay at missing-rules values', async () => {
    const fetchDeviceRules = vi.fn().mockResolvedValue({ allow_early_clock_in: true, early_clock_in_minutes: 3 });
    const r = await resolvePunchClockLaborRules({ directRow: null, paired: true, locationId: 'mh', fetchDeviceRules });
    expect(fetchDeviceRules).toHaveBeenCalledWith('mh');
    expect(r).toEqual({
      allow_unscheduled_clock_in: true,
      allow_early_clock_in: true,
      early_clock_in_minutes: 3,
      meal_break_duration: null,
      rest_break_duration: null,
    });
    // Break buttons unchanged: meal falls back to 30, rest stays blank (no Rest button).
    expect(storeBreakMinutes('unpaid', r)).toBe(30);
    expect(r!.rest_break_duration && Number(r!.rest_break_duration) > 0).toBeFalsy();
  });

  it('paired tablet: lookup returns nothing or fails: unchanged', async () => {
    expect(await resolvePunchClockLaborRules({ directRow: null, paired: true, locationId: 'x', fetchDeviceRules: async () => null })).toBeNull();
    expect(await resolvePunchClockLaborRules({ directRow: null, paired: true, locationId: 'x', fetchDeviceRules: async () => { throw new Error('offline'); } })).toBeNull();
  });

  it('null columns fall back to the same defaults as the direct read', () => {
    expect(laborRulesFromRow({})).toEqual({ allow_unscheduled_clock_in: true, allow_early_clock_in: true, early_clock_in_minutes: 30, meal_break_duration: null, rest_break_duration: null });
    expect(laborRulesFromDeviceRow({ allow_early_clock_in: null, early_clock_in_minutes: null })).toMatchObject({ allow_early_clock_in: true, early_clock_in_minutes: 30 });
  });

  it('early clock-in window: 3 minutes before start is allowed, 4 is not, and missing rules block until start', () => {
    // Mirrors canClockIn / handleClockIn in PunchClock.tsx.
    const allowed = (rules: { allow_early_clock_in: boolean; early_clock_in_minutes: number } | null, now: Date, start: Date) => {
      if (!rules?.allow_early_clock_in) return now >= start;
      return now >= new Date(start.getTime() - (rules.early_clock_in_minutes ?? 30) * 60000);
    };
    const start = new Date('2026-12-27T11:45:00Z');
    const before = (m: number) => new Date(start.getTime() - m * 60000);
    const fixed = laborRulesFromDeviceRow({ allow_early_clock_in: true, early_clock_in_minutes: 3 });
    expect(allowed(null, before(1), start)).toBe(false); // today on a paired tablet
    expect(allowed(fixed, before(4), start)).toBe(false);
    expect(allowed(fixed, before(3), start)).toBe(true);
    expect(allowed(fixed, before(1), start)).toBe(true);
    const off = laborRulesFromDeviceRow({ allow_early_clock_in: false, early_clock_in_minutes: 30 });
    expect(allowed(off, before(1), start)).toBe(false); // store with early clock-in off still waits for start
  });
});
