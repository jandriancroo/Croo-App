import { describe, expect, it } from 'vitest';
import { allInScopeChecked, checkAllInScope, diffAssignments, mirrorFlagUpdate } from './locationAccess';

const scope = [{ id: 'sandbox-a' }, { id: 'sandbox-b' }];
describe('explicit location assignments', () => {
  it('requires every in-scope store, never a vacuous empty scope', () => {
    expect(allInScopeChecked(['sandbox-a'], scope)).toBe(false);
    expect(allInScopeChecked(['sandbox-a', 'sandbox-b', 'other-org'], scope)).toBe(true);
    expect(allInScopeChecked([], [])).toBe(false);
  });
  it('checks only scope additions and preserves existing outside assignments', () => {
    expect(checkAllInScope(['other-org', 'sandbox-a'], scope)).toEqual(['other-org', 'sandbox-a', 'sandbox-b']);
    expect(checkAllInScope([], scope)).toEqual(['sandbox-a', 'sandbox-b']);
  });
  it('diffs additions, removals and schedule changes without touching unchanged rows', () => {
    const before = [{ location_id: 'keep', show_on_schedule: true }, { location_id: 'change', show_on_schedule: true }, { location_id: 'remove', show_on_schedule: false }];
    const after = [{ location_id: 'keep', show_on_schedule: true }, { location_id: 'change', show_on_schedule: false }, { location_id: 'add', show_on_schedule: true }];
    expect(diffAssignments(before, after)).toEqual({ inserts: [after[2]], deletes: [before[2]], updates: [after[1]] });
    expect(diffAssignments(before, before)).toEqual({ inserts: [], deletes: [], updates: [] });
  });
  it('omits unchanged flags and every non-admin flag', () => {
    expect(mirrorFlagUpdate(true, true, true)).toEqual({});
    expect(mirrorFlagUpdate(true, false, false)).toEqual({});
    expect(mirrorFlagUpdate(false, false, true)).toEqual({});
    expect(mirrorFlagUpdate(false, true, false)).toEqual({});
    expect(mirrorFlagUpdate(true, true, false)).toEqual({ all_locations_enabled: false });
    expect(mirrorFlagUpdate(true, false, true)).toEqual({ all_locations_enabled: true });
  });
});