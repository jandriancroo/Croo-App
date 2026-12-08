import { describe, expect, it } from 'vitest';
import { displayEmployeeName, getDisplayName } from './displayName';

describe('displayEmployeeName', () => {
  it('deleted with a former name shows "Former employee, <name>"', () => {
    expect(displayEmployeeName({ full_name: 'Former employee', deleted_at: '2026-12-08T17:00:00Z', former_name: 'Tara Target' })).toBe('Former employee, Tara Target');
  });
  it('not deleted shows full_name', () => {
    expect(displayEmployeeName({ full_name: 'Tara Target', deleted_at: null, former_name: 'Old Name' })).toBe('Tara Target');
  });
  it('deleted without a former name shows full_name', () => {
    expect(displayEmployeeName({ full_name: 'Former employee', deleted_at: '2026-12-08T17:00:00Z', former_name: null })).toBe('Former employee');
  });
  it('getDisplayName is unchanged for non-deleted people', () => {
    expect(getDisplayName('Robert Smith', 'Bobby')).toBe('Bobby Smith');
  });
});
