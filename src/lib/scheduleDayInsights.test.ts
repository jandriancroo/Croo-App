import { describe, expect, it } from 'vitest';
import {
  dayPhase,
  resolveInsightSales,
  resolveInsightLabor,
  insightLaborPercent,
  insightSalesPerLaborHour,
} from './scheduleDayInsights';

// RC-122: one rule shared by Week Insights (LaborTotals) and mobile Day Insights (DayInsightsBar).
describe('scheduleDayInsights', () => {
  it('phases a day against store-local today', () => {
    expect(dayPhase('2026-12-10', '2026-12-11')).toBe('completed');
    expect(dayPhase('2026-12-11', '2026-12-11')).toBe('today');
    expect(dayPhase('2026-12-12', '2026-12-11')).toBe('future');
  });

  it('today and future use the goal (override > living > planning), never partial live sales', () => {
    const row = { net_sales: 154.71, initial_projection: 3800, living_projection: 3892, override_projection: null };
    expect(resolveInsightSales('today', row)).toMatchObject({ value: 3892, source: 'living' });
    expect(resolveInsightSales('future', row)).toMatchObject({ value: 3892, source: 'living' });
    expect(resolveInsightSales('today', { ...row, override_projection: 4200 })).toMatchObject({ value: 4200, source: 'override' });
    expect(resolveInsightSales('future', { initial_projection: 3800 })).toMatchObject({ value: 3800, source: 'planning' });
    expect(resolveInsightSales('today', { net_sales: 22 })).toMatchObject({ value: 0, source: 'none' });
  });

  it('past days use actual net_sales', () => {
    expect(resolveInsightSales('completed', { net_sales: 2579.456, living_projection: 2000 })).toMatchObject({ value: 2579.46, source: 'historical' });
    expect(resolveInsightSales('completed', null)).toMatchObject({ value: 0, source: 'historical' });
  });

  it('labor: past = actual when present, today/future = scheduled', () => {
    const sched = { hours: 43.5, cost: 941 };
    const actual = { hours: 4.1, cost: 89 };
    expect(resolveInsightLabor('today', actual, sched)).toEqual({ ...sched, isActual: false });
    expect(resolveInsightLabor('future', actual, sched)).toEqual({ ...sched, isActual: false });
    expect(resolveInsightLabor('completed', actual, sched)).toEqual({ ...actual, isActual: true });
    expect(resolveInsightLabor('completed', null, sched)).toEqual({ ...sched, isActual: false });
  });

  it('labor % and $/LH', () => {
    expect(insightLaborPercent(941, 3892).toFixed(1)).toBe('24.2');
    expect(insightSalesPerLaborHour(3892, 43.5).toFixed(2)).toBe('89.47');
    expect(insightLaborPercent(941, 0)).toBe(0);
    expect(insightSalesPerLaborHour(3892, 0)).toBe(0);
  });
});
