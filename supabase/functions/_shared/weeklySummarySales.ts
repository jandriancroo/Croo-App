// Logs page Weekly Summary sales: read the ONE shared daily sales source,
// public.sales_cache (net_sales per location_id + sale_date), instead of calling
// fetch-qubeyond-sales, which only answers for QuBeyond (Blaze) stores and left
// every Clover / Toast / Aloha store at $0 "Weekly sales data unavailable."
// sales_cache is the same table the Weekly Pulse email (support-email-service
// sendWeeklySummaryEmail) sums for the week, so both show the same number.

export interface SalesCacheRow {
  sale_date?: string | null;
  net_sales?: number | string | null;
}

/** Shape WeeklySummaryEntry.tsx expects for each daily_sales item. */
export interface DailySales {
  date: string;
  sales: number;
}

export interface WeeklySalesAggregate {
  totalSales: number;
  dailySales: DailySales[];
  /** false = no sales_cache rows at all for this store in this week. */
  hasSalesData: boolean;
  /** Number of days in the week that have a sales_cache row. */
  daysWithRows: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const toNumber = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** "YYYY-MM-DD" for every day from start to end inclusive (noon anchor avoids DST/UTC slips). */
export function weekDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(startDate + "T12:00:00Z");
  const end = new Date(endDate + "T12:00:00Z");
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return dates;
  const current = new Date(start);
  // Guard against a reversed or absurd range.
  for (let i = 0; current <= end && i < 62; i++) {
    dates.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Aggregate sales_cache rows into the weekly total and the day-by-day list.
 * - One entry per day of the week, in date order; a day with no row (e.g. a
 *   closed holiday) shows $0.
 * - Rows are unique per (location_id, sale_date); if duplicates ever appear
 *   they are summed, matching a plain SUM(net_sales).
 * - No rows at all -> totalSales 0, dailySales [] (chart stays hidden),
 *   hasSalesData false, so the caller keeps "Weekly sales data unavailable."
 */
export function aggregateWeeklySales(
  rows: SalesCacheRow[] | null | undefined,
  weekStart: string,
  weekEnd: string,
): WeeklySalesAggregate {
  const weekDates = weekDateRange(weekStart, weekEnd);
  const inWeek = new Set(weekDates);
  const byDate = new Map<string, number>();

  for (const r of rows || []) {
    const d = typeof r?.sale_date === "string" ? r.sale_date.slice(0, 10) : "";
    if (!inWeek.has(d)) continue;
    byDate.set(d, (byDate.get(d) ?? 0) + toNumber(r?.net_sales));
  }

  if (byDate.size === 0) {
    return { totalSales: 0, dailySales: [], hasSalesData: false, daysWithRows: 0 };
  }

  const dailySales: DailySales[] = weekDates.map((date) => ({
    date,
    sales: round2(byDate.get(date) ?? 0),
  }));
  const totalSales = round2(dailySales.reduce((sum, d) => sum + d.sales, 0));
  return { totalSales, dailySales, hasSalesData: true, daysWithRows: byDate.size };
}

/** Summary sentence stored in ai_summary (same wording as before). */
export function weeklySalesSummaryText(totalSales: number): string {
  return totalSales > 0
    ? `Total weekly sales: $${totalSales.toLocaleString()}.`
    : "Weekly sales data unavailable.";
}
