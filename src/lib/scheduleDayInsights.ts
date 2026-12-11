/**
 * Schedule Insights — the ONE rule for which numbers a day shows.
 *
 * Used by both the desktop/Week "Week Insights" bar (LaborTotals) and the mobile
 * "Day Insights" bar (DayInsightsBar) so the two surfaces can never disagree.
 *
 *   Sales → past days: actual net_sales
 *           today + future days: the daily goal / projection (override > living > planning).
 *           Today's partial live sales (e.g. $22 at 11 AM) are never used, because
 *           full-day labor over partial sales blows labor % up (607.9% / 4,290%).
 *   Labor → past days: actual labor (get_store_labor) when a row exists
 *           today + future days: scheduled labor from the ONE week-pay calculation.
 */
import { resolveProjection, type ProjectionData, type ProjectionSource } from '@/hooks/useResolvedProjection';

export type DayPhase = 'completed' | 'today' | 'future';
export type InsightSalesSource = 'manual' | 'historical' | 'ai' | ProjectionSource;

/** Past = before today, today = today, future = after today (dates are yyyy-MM-dd in the store timezone). */
export function dayPhase(dateStr: string, todayStr: string): DayPhase {
  if (dateStr < todayStr) return 'completed';
  if (dateStr === todayStr) return 'today';
  return 'future';
}

export interface InsightSalesRow extends ProjectionData {
  net_sales?: number | null;
}

export interface InsightSales {
  /** The number used for the Sales cell, labor % and $/LH. 0 = nothing to show. */
  value: number;
  source: InsightSalesSource;
  /** Today / future: the resolved daily goal (value may be null when there is no goal). */
  goal: { value: number | null; source: ProjectionSource } | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Which sales number a day uses (see file header). */
export function resolveInsightSales(phase: DayPhase, row: InsightSalesRow | null | undefined): InsightSales {
  if (phase === 'completed') {
    const net = Number(row?.net_sales) || 0;
    return { value: net > 0 ? round2(net) : 0, source: 'historical', goal: null };
  }
  const resolved = resolveProjection(row);
  const has = resolved.source !== 'none';
  return {
    value: has ? round2(Number(resolved.value) || 0) : 0,
    source: has ? resolved.source : 'none',
    goal: { value: resolved.value, source: resolved.source },
  };
}

export interface InsightLabor {
  hours: number;
  cost: number;
  isActual: boolean;
}

/**
 * Which labor a day uses (see file header).
 * `actual` = the server labor row for the day, or null/undefined when there is none.
 */
export function resolveInsightLabor(
  phase: DayPhase,
  actual: { hours: number; cost: number } | null | undefined,
  scheduled: { hours: number; cost: number },
): InsightLabor {
  if (phase === 'completed' && actual) {
    return { hours: actual.hours, cost: actual.cost, isActual: true };
  }
  return { hours: scheduled.hours, cost: scheduled.cost, isActual: false };
}

export function insightLaborPercent(laborCost: number, sales: number): number {
  return sales > 0 ? (laborCost / sales) * 100 : 0;
}

export function insightSalesPerLaborHour(sales: number, hours: number): number {
  return hours > 0 ? sales / hours : 0;
}
