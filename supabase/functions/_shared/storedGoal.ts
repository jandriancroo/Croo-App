import { DateTime } from 'npm:luxon@3.7.2';
import { resolveGoal } from './cubeMetrics.ts';

export interface StoredGoalRow {
  sale_date?: string;
  override_projection?: number | string | null;
  living_projection?: number | string | null;
  initial_projection?: number | string | null;
}

// No history, current actuals, or legacy projected_sales fallback.
export function resolveStoredGoal(row?: StoredGoalRow | null): number {
  return resolveGoal(row);
}

export function storedGoalBreakdown<T extends { date: string; sales: number }>(
  start: string, end: string, actuals: T[], rows: StoredGoalRow[],
): (Partial<T> & { date: string; sales: number; projected: number })[] {
  const goals = new Map(rows.map(row => [row.sale_date, row]));
  const byDate = new Map(actuals.map(row => [row.date, row]));
  const result: (Partial<T> & { date: string; sales: number; projected: number })[] = [];
  for (let day = DateTime.fromFormat(start, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
    day.toFormat('yyyy-MM-dd') <= end; day = day.plus({ days: 1 })) {
    const date = day.toFormat('yyyy-MM-dd');
    // Keep the day's other figures (guest and pizza counts); only the goal is added here.
    const actual: Partial<T> | undefined = byDate.get(date);
    result.push({ ...actual, date, sales: actual?.sales ?? 0, projected: resolveStoredGoal(goals.get(date)) });
  }
  return result;
}