import { AlertTriangle } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { PayrollSummary } from '@/lib/payroll/payrollSummaryView';

/**
 * The Payroll Summary table shown when a pay period is closed. Rate and Gross (and the gross grand total)
 * only when showPay (org admin / super admin, canSeePayrollPay); everyone else sees hours + tips only.
 */
export function PayrollSummaryTable({ summary, showPay }: { summary: PayrollSummary; showPay: boolean }) {
  const t = summary.totals;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Employee</TableHead>
          {showPay && <TableHead className="text-right">Rate</TableHead>}
          <TableHead className="text-right">Reg</TableHead>
          <TableHead className="text-right">OT</TableHead>
          <TableHead className="text-right">DT</TableHead>
          <TableHead className="text-right">PTO</TableHead>
          <TableHead className="text-right">Tips</TableHead>
          {showPay && <TableHead className="text-right">Gross</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.employees.map((emp, index) => (
          <TableRow key={index}>
            <TableCell className="font-medium">{emp.name}</TableCell>
            {showPay && (
              <TableCell className="text-right text-muted-foreground">
                {emp.wageMissing ? <span className="text-destructive">wage missing</span> : `$${emp.wage.toFixed(2)}`}
              </TableCell>
            )}
            <TableCell className="text-right">{emp.regularHours.toFixed(2)}</TableCell>
            <TableCell className="text-right">{emp.overtimeHours.toFixed(2)}</TableCell>
            <TableCell className="text-right">{emp.doubleOvertimeHours.toFixed(2)}</TableCell>
            <TableCell className="text-right">{emp.ptoHours.toFixed(2)}</TableCell>
            <TableCell className="text-right text-green-600">{emp.tips > 0 ? `$${emp.tips.toFixed(2)}` : '-'}</TableCell>
            {showPay && <TableCell className="text-right font-semibold">${emp.grossWages.toFixed(2)}</TableCell>}
          </TableRow>
        ))}
        <TableRow className="font-bold bg-muted/50">
          <TableCell>TOTALS</TableCell>
          {showPay && <TableCell></TableCell>}
          <TableCell className="text-right">{t.regularHours.toFixed(2)}</TableCell>
          <TableCell className="text-right">{t.overtimeHours.toFixed(2)}</TableCell>
          <TableCell className="text-right">{t.doubleOvertimeHours.toFixed(2)}</TableCell>
          <TableCell className="text-right">{t.ptoHours.toFixed(2)}</TableCell>
          <TableCell className="text-right text-green-600">{t.tips > 0 ? `$${t.tips.toFixed(2)}` : '-'}</TableCell>
          {showPay && <TableCell className="text-right text-lg">${t.grossWages.toFixed(2)}</TableCell>}
        </TableRow>
      </TableBody>
    </Table>
  );
}

/** The "wage missing" note above the summary: only where Rate / Gross are shown (it explains a $0 gross). */
export function PayrollWageMissingNote({ summary, showPay }: { summary: PayrollSummary; showPay: boolean }) {
  if (!showPay || summary.wageMissingNames.length === 0) return null;
  return (
    <div role="alert" className="m-4 mb-0 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
      <span>
        Wage missing for: {summary.wageMissingNames.join(', ')}. Their gross wages show $0 — your payroll provider has the real rates.
      </span>
    </div>
  );
}
