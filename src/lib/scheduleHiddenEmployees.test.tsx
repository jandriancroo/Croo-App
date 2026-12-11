import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hiddenEmployeesStorageKey,
  readHiddenEmployees,
  resetHiddenEmployeesCache,
  useScheduleHiddenEmployees,
} from './scheduleHiddenEmployees';

beforeEach(() => {
  localStorage.clear();
  resetHiddenEmployeesCache();
});
afterEach(() => vi.restoreAllMocks());

describe('scheduleHiddenEmployees storage', () => {
  it('keys by store + week and rejects missing / malformed parts', () => {
    expect(hiddenEmployeesStorageKey('locA', '2026-12-07')).toBe('croo-schedule-hidden-employees:v1:locA:2026-12-07');
    expect(hiddenEmployeesStorageKey(null, '2026-12-07')).toBeNull();
    expect(hiddenEmployeesStorageKey('locA', '12/07/2026')).toBeNull();
  });

  it('hide, show one, show all', () => {
    const { result } = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    expect(result.current.hiddenIds.size).toBe(0);
    act(() => result.current.hideEmployee('e1'));
    act(() => result.current.hideEmployee('e2'));
    act(() => result.current.hideEmployee('e1')); // duplicate is a no-op
    expect([...result.current.hiddenIds].sort()).toEqual(['e1', 'e2']);

    act(() => result.current.showEmployee('e1'));
    expect([...result.current.hiddenIds]).toEqual(['e2']);

    act(() => result.current.showAll());
    expect(result.current.hiddenIds.size).toBe(0);
    expect(localStorage.getItem(hiddenEmployeesStorageKey('locA', '2026-12-07')!)).toBeNull();
  });

  it('is isolated across weeks and across stores', () => {
    const a = renderHook(({ loc, week }) => useScheduleHiddenEmployees(loc, week), {
      initialProps: { loc: 'locA', week: '2026-12-07' },
    });
    act(() => a.result.current.hideEmployee('e1'));
    expect(a.result.current.hiddenIds.has('e1')).toBe(true);

    // Next week, same store: nothing hidden.
    a.rerender({ loc: 'locA', week: '2026-12-14' });
    expect(a.result.current.hiddenIds.size).toBe(0);

    // Same week, other store: nothing hidden.
    a.rerender({ loc: 'locB', week: '2026-12-07' });
    expect(a.result.current.hiddenIds.size).toBe(0);
    act(() => a.result.current.hideEmployee('e9'));

    // Back to the original store + week: e1 is still hidden there, e9 is not.
    a.rerender({ loc: 'locA', week: '2026-12-07' });
    expect([...a.result.current.hiddenIds]).toEqual(['e1']);

    expect(readHiddenEmployees(hiddenEmployeesStorageKey('locB', '2026-12-07'))).toEqual(['e9']);
    expect(readHiddenEmployees(hiddenEmployeesStorageKey('locA', '2026-12-14'))).toEqual([]);
  });

  it('shares state between separate hook users (popover, grid, pill)', () => {
    const grid = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    const pill = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    act(() => grid.result.current.hideEmployee('e1'));
    expect(pill.result.current.hiddenIds.has('e1')).toBe(true);
    act(() => pill.result.current.showAll());
    expect(grid.result.current.hiddenIds.size).toBe(0);
  });

  it('survives a reload (reads back from localStorage) and ignores corrupt values', () => {
    const first = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    act(() => first.result.current.hideEmployee('e1'));
    first.unmount();
    resetHiddenEmployeesCache();
    const again = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    expect([...again.result.current.hiddenIds]).toEqual(['e1']);

    localStorage.setItem(hiddenEmployeesStorageKey('locA', '2026-12-14')!, '{not json');
    expect(readHiddenEmployees(hiddenEmployeesStorageKey('locA', '2026-12-14'))).toEqual([]);
  });

  it('does not crash when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { result } = renderHook(() => useScheduleHiddenEmployees('locA', '2026-12-07'));
    expect(result.current.hiddenIds.size).toBe(0);
    act(() => result.current.hideEmployee('e1'));
    expect(result.current.hiddenIds.has('e1')).toBe(true);
  });
});
