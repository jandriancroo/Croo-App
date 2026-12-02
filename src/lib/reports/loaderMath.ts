// Pure Reports loader math; also exercised against the Theo tool with identical fixtures.
import { periodSalesTotals, periodAvgTicket, type PeriodSalesRow } from './periodTotals.ts';
import { deriveMetricTotals, sumLaborRows } from './metricRegistry.ts';

export function reportPeriodTotals(rows: PeriodSalesRow[], labor: { hours: number; cost: number }[] | null, singleDay: boolean) {
  const sales = periodSalesTotals(rows);
  return { sales, labor: sumLaborRows(labor), metrics: deriveMetricTotals(sales, periodAvgTicket(rows, singleDay), labor) };
}