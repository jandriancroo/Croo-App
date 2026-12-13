import type { PayrollSummary } from '@/lib/payroll/payrollSummaryView';
export const SUMMARY: PayrollSummary = {
  employees: [
    { name: 'Aubrey Adams', odId: 'a', wage: 18.5, wageMissing: false, regularHours: 40, overtimeHours: 2.5, ptoHours: 8, doubleOvertimeHours: 0, openShiftCount: 0, tips: 42.1, grossWages: 809.38, totalCompensation: 851.48 },
    { name: 'Smith, "Bo"', odId: 'b', wage: 0, wageMissing: true, regularHours: 12, overtimeHours: 0, ptoHours: 0, doubleOvertimeHours: 1, openShiftCount: 0, tips: 0, grossWages: 0, totalCompensation: 0 },
  ],
  totals: { regularHours: 52, overtimeHours: 2.5, doubleOvertimeHours: 1, ptoHours: 8, tips: 42.1, grossWages: 809.38, totalCompensation: 851.48 },
  openShiftCount: 0,
  wageMissingNames: ['Smith, "Bo"'],
};
