import { describe, it, expect } from 'vitest';
import { buildPayrollNameById, payrollExportName } from './usePayrollData';

describe('payroll export name', () => {
  const cards = [
    { profile: { id: 'd', full_name: 'Former employee', deleted_at: '2026-12-08T00:00:00Z', former_name: 'Dana Smith' } },
    { profile: { id: 'a', full_name: 'Alex Davis', deleted_at: null, former_name: null } },
  ];
  const map = buildPayrollNameById(cards);
  it('deleted person shows Former employee, <name>', () => {
    expect(payrollExportName({ user_id: 'd', full_name: 'Former employee' }, map)).toBe('Former employee, Dana Smith');
  });
  it('non-deleted person unchanged', () => {
    expect(payrollExportName({ user_id: 'a', full_name: 'Alex Davis' }, map)).toBe('Alex Davis');
  });
  it('no time card falls back to server name', () => {
    expect(payrollExportName({ user_id: 'x', full_name: 'Sam Lee' }, map)).toBe('Sam Lee');
  });
});
