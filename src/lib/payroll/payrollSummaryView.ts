/**
 * Payroll Summary + CSV / PDF export columns (Jordan 2026-12-12, [t3865u]).
 * Rate, Gross Wages, Total Compensation and the gross grand totals show ONLY to org admins and super admins.
 * Everyone else who can close a period sees the hours columns (Reg, OT, DT, PTO) and Tips, with no pay amounts.
 * Server pay math (payroll_hours hours / OT / DT / PTO) is the same for everyone; this only decides what is shown.
 */

export interface PayrollSummaryEmployee {
  name: string;
  odId: string;
  wage: number;
  wageMissing: boolean;
  regularHours: number;
  overtimeHours: number;
  ptoHours: number;
  doubleOvertimeHours: number;
  openShiftCount: number;
  tips: number;
  grossWages: number;
  totalCompensation: number;
}
export interface PayrollSummaryTotals {
  regularHours: number; overtimeHours: number; doubleOvertimeHours: number; ptoHours: number;
  tips: number; grossWages: number; totalCompensation: number;
}
export interface PayrollSummary {
  employees: PayrollSummaryEmployee[];
  totals: PayrollSummaryTotals;
  openShiftCount: number;
  wageMissingNames: string[];
}

/** Rate / Gross / Total Compensation (and their grand totals): org admin + super admin only. */
export function canSeePayrollPay(role: string | null | undefined): boolean {
  return role === 'org_admin' || role === 'super_admin';
}

const csvEsc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The payroll CSV, exactly as before for org admins / super admins; hours + tips only for everyone else. */
export function buildPayrollCsv(summary: PayrollSummary, showPay: boolean): string {
  const t = summary.totals;
  if (!showPay) {
    const headers = ['Employee', 'Regular Hours', 'Overtime Hours', 'Double Time Hours', 'PTO Hours', 'Tips'];
    const rows = summary.employees.map(emp => [
      csvEsc(emp.name || ''),
      emp.regularHours.toFixed(2),
      emp.overtimeHours.toFixed(2),
      emp.doubleOvertimeHours.toFixed(2),
      emp.ptoHours.toFixed(2),
      emp.tips.toFixed(2),
    ]);
    rows.push(['TOTALS', t.regularHours.toFixed(2), t.overtimeHours.toFixed(2), t.doubleOvertimeHours.toFixed(2), t.ptoHours.toFixed(2), t.tips.toFixed(2)]);
    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  }
  const headers = ['Employee', 'Hourly Wage', 'Regular Hours', 'Overtime Hours', 'Double Time Hours', 'PTO Hours', 'Tips', 'Gross Wages', 'Total Compensation'];
  const rows = summary.employees.map(emp => [
    csvEsc(emp.name || ''),
    emp.wageMissing ? 'wage missing' : emp.wage.toFixed(2),
    emp.regularHours.toFixed(2),
    emp.overtimeHours.toFixed(2),
    emp.doubleOvertimeHours.toFixed(2),
    emp.ptoHours.toFixed(2),
    emp.tips.toFixed(2),
    emp.grossWages.toFixed(2),
    emp.totalCompensation.toFixed(2)
  ]);
  rows.push(['TOTALS', '', t.regularHours.toFixed(2), t.overtimeHours.toFixed(2), t.doubleOvertimeHours.toFixed(2), t.ptoHours.toFixed(2), t.tips.toFixed(2), t.grossWages.toFixed(2), t.totalCompensation.toFixed(2)]);
  if (summary.wageMissingNames.length) {
    rows.push([csvEsc(`Note: wage missing for ${summary.wageMissingNames.join(', ')} (gross wages shown as 0)`)]);
  }
  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}

const escHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** The payroll PDF (print) page, exactly as before for org admins / super admins; hours + tips only otherwise. */
export function buildPayrollPdfHtml(summary: PayrollSummary, periodLabel: string, showPay: boolean): string {
  const t = summary.totals;
  const pay = (cell: string) => (showPay ? cell : '');
  return `
      <html>
        <head>
          <title>Payroll Report - ${periodLabel}</title>
          <style>
            body { font-family: system-ui, sans-serif; padding: 40px; }
            h1 { font-size: 24px; margin-bottom: 8px; }
            h2 { font-size: 14px; color: #666; margin-bottom: 24px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { padding: 8px; text-align: left; border-bottom: 1px solid #ddd; }
            th { background: #f5f5f5; font-weight: 600; }
            .right { text-align: right; }
            .total { font-weight: bold; background: #f0f0f0; }
            .summary { margin-top: 24px; padding: 16px; background: #f9f9f9; border-radius: 8px; }
            .summary-row { display: flex; justify-content: space-between; padding: 4px 0; }
            .summary-total { font-size: 18px; font-weight: bold; border-top: 2px solid #333; margin-top: 8px; padding-top: 8px; }
          </style>
        </head>
        <body>
          <h1>Payroll Report</h1>
          <h2>${periodLabel}</h2>
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                ${pay('<th class="right">Hourly Wage</th>')}
                <th class="right">Regular Hours</th>
                <th class="right">Overtime Hours</th>
                <th class="right">Double Time Hours</th>
                <th class="right">PTO Hours</th>
                <th class="right">Tips</th>
                ${pay('<th class="right">Gross Wages</th>')}
                ${pay('<th class="right">Total Compensation</th>')}
              </tr>
            </thead>
            <tbody>
              ${summary.employees.map(emp => `
                <tr>
                  <td>${escHtml(emp.name || '')}</td>
                  ${pay(`<td class="right">${emp.wageMissing ? 'wage missing' : `$${emp.wage.toFixed(2)}`}</td>`)}
                  <td class="right">${emp.regularHours.toFixed(2)}</td>
                  <td class="right">${emp.overtimeHours.toFixed(2)}</td>
                  <td class="right">${emp.doubleOvertimeHours.toFixed(2)}</td>
                  <td class="right">${emp.ptoHours.toFixed(2)}</td>
                  <td class="right">$${emp.tips.toFixed(2)}</td>
                  ${pay(`<td class="right">$${emp.grossWages.toFixed(2)}</td>`)}
                  ${pay(`<td class="right">$${emp.totalCompensation.toFixed(2)}</td>`)}
                </tr>
              `).join('')}
              <tr class="total">
                <td>TOTALS</td>
                ${pay('<td></td>')}
                <td class="right">${t.regularHours.toFixed(2)}</td>
                <td class="right">${t.overtimeHours.toFixed(2)}</td>
                <td class="right">${t.doubleOvertimeHours.toFixed(2)}</td>
                <td class="right">${t.ptoHours.toFixed(2)}</td>
                <td class="right">$${t.tips.toFixed(2)}</td>
                ${pay(`<td class="right">$${t.grossWages.toFixed(2)}</td>`)}
                ${pay(`<td class="right">$${t.totalCompensation.toFixed(2)}</td>`)}
              </tr>
            </tbody>
          </table>
          ${showPay && summary.wageMissingNames.length ? `<p style="margin-top:12px;color:#b45309;"><strong>Note:</strong> wage missing for ${escHtml(summary.wageMissingNames.join(', '))} (gross wages shown as 0)</p>` : ''}
          <div class="summary">
            <div class="summary-row"><span>Total Regular Hours:</span><span>${t.regularHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Total Overtime Hours:</span><span>${t.overtimeHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Total Double Time Hours:</span><span>${t.doubleOvertimeHours.toFixed(2)}</span></div>
            <div class="summary-row"><span>Approved PTO Hours:</span><span>${t.ptoHours.toFixed(2)}</span></div>
            ${pay(`<div class="summary-row summary-total"><span>Total Gross Wages:</span><span>$${t.grossWages.toFixed(2)}</span></div>`)}
          </div>
        </body>
      </html>
    `;
}
