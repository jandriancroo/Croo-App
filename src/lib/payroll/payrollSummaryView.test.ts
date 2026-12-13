import { describe, expect, it } from 'vitest';
import { buildPayrollCsv, buildPayrollPdfHtml, canSeePayrollPay } from './payrollSummaryView';
import { SUMMARY } from './__fixtures__/payrollSummary';

const PAY = /Hourly Wage|Gross|Total Compensation|wage missing|18\.50|809\.38|851\.48/;

describe('canSeePayrollPay: Rate / Gross only for org admin + super admin', () => {
  it.each([['org_admin', true], ['super_admin', true], ['admin', false], ['manager', false], ['shift_manager', false],
    ['team_member', false], ['brand_admin', false], ['scheduling_manager', false], [null, false], [undefined, false]] as const)('%s -> %s', (role, ok) => {
    expect(canSeePayrollPay(role)).toBe(ok);
  });
});

describe('payroll CSV', () => {
  it('org admin / super admin: byte-for-byte the pre-change export (Rate, Gross, Total Comp, grand totals, wage-missing note)', () => {
    expect(buildPayrollCsv(SUMMARY, true)).toBe([
      'Employee,Hourly Wage,Regular Hours,Overtime Hours,Double Time Hours,PTO Hours,Tips,Gross Wages,Total Compensation',
      'Aubrey Adams,18.50,40.00,2.50,0.00,8.00,42.10,809.38,851.48',
      '"Smith, ""Bo""",wage missing,12.00,0.00,1.00,0.00,0.00,0.00,0.00',
      'TOTALS,,52.00,2.50,1.00,8.00,42.10,809.38,851.48',
      '"Note: wage missing for Smith, ""Bo"" (gross wages shown as 0)"',
    ].join('\n'));
  });
  it('admin / manager: hours + tips only, same hour totals, no pay amounts anywhere', () => {
    const csv = buildPayrollCsv(SUMMARY, false);
    expect(csv).toBe([
      'Employee,Regular Hours,Overtime Hours,Double Time Hours,PTO Hours,Tips',
      'Aubrey Adams,40.00,2.50,0.00,8.00,42.10',
      '"Smith, ""Bo""",12.00,0.00,1.00,0.00,0.00',
      'TOTALS,52.00,2.50,1.00,8.00,42.10',
    ].join('\n'));
    expect(csv).not.toMatch(PAY);
  });
});

describe('payroll PDF', () => {
  it('org admin / super admin: Rate, Gross, Total Comp columns + Total Gross Wages', () => {
    const html = buildPayrollPdfHtml(SUMMARY, 'Dec 1 - Dec 14', true);
    for (const s of ['Hourly Wage', 'Gross Wages', 'Total Compensation', '$18.50', '$809.38', '$851.48', 'Total Gross Wages:', 'wage missing for Smith, &quot;Bo&quot;']) expect(html).toContain(s);
  });
  it('admin / manager: Reg / OT / DT / PTO / Tips and the hour totals only', () => {
    const html = buildPayrollPdfHtml(SUMMARY, 'Dec 1 - Dec 14', false);
    expect(html).not.toMatch(PAY);
    for (const s of ['Regular Hours', 'Overtime Hours', 'Double Time Hours', 'PTO Hours', 'Tips', '52.00', '$42.10', 'Total Regular Hours:', 'Approved PTO Hours:']) expect(html).toContain(s);
  });
});
