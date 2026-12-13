import { render, screen, cleanup, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PayrollSummaryTable, PayrollWageMissingNote } from './PayrollSummaryTable';
import { canSeePayrollPay } from '@/lib/payroll/payrollSummaryView';
import { SUMMARY } from '@/lib/payroll/__fixtures__/payrollSummary';

afterEach(cleanup);
const show = (role: string) => {
  const showPay = canSeePayrollPay(role);
  render(<><PayrollWageMissingNote summary={SUMMARY} showPay={showPay} /><PayrollSummaryTable summary={SUMMARY} showPay={showPay} /></>);
  return screen.getAllByRole('columnheader').map((h) => h.textContent);
};

describe('Payroll Summary (period close)', () => {
  it.each(['org_admin', 'super_admin'])('%s: Rate + Gross columns and the gross grand total', (role) => {
    expect(show(role)).toEqual(['Employee', 'Rate', 'Reg', 'OT', 'DT', 'PTO', 'Tips', 'Gross']);
    const totals = screen.getByText('TOTALS').closest('tr')!;
    expect(within(totals).getByText('$809.38')).toBeInTheDocument();
    expect(screen.getByText('$18.50')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Wage missing for');
  });
  it.each(['admin', 'manager'])('%s: Reg / OT / DT / PTO / Tips only — no rate, gross or gross total', (role) => {
    expect(show(role)).toEqual(['Employee', 'Reg', 'OT', 'DT', 'PTO', 'Tips']);
    const table = screen.getByRole('table');
    expect(table.textContent).not.toMatch(/18\.50|809\.38|wage missing/);
    expect(within(screen.getByText('TOTALS').closest('tr')!).getAllByRole('cell').map((c) => c.textContent)).toEqual(['TOTALS', '52.00', '2.50', '1.00', '8.00', '$42.10']);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
