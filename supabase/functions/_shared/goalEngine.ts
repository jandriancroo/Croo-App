import { DateTime } from 'npm:luxon@3.7.2';
import { calculateDailyGoal, computeAndSavePace, getHolidayAwareComparison } from './projections.ts';
import { getLocationTimezone, todayInTimezone, weekStartFor } from './weekProjections.ts';
import { getActivePosSource } from './posSources.ts';
import { finishedSameWeekdayHistory } from './finishedSameWeekdayHistory.ts';
import { isDateClosed, isHolidayKey, type HolidayKey, type StoreClosures } from './storeClosures.ts';
import { resolveGoal } from './cubeMetrics.ts';

export interface SalesDay { sale_date: string; net_sales: number | null }
export interface GoalHistory {
  windowStart: string; windowEnd: string; sales: Map<string, number>; today: string;
  // Store closures (Jordan, Dec 25 2026): marked full-day closed dates are skipped in the
  // 4-week same-weekday history and never get a projection written.
  closures?: StoreClosures;
  // Saved goals (override > living > initial) used as stand-ins for today/future history days.
  goals?: Map<string, number>;
  overrides?: Map<string, number>;
}
/** Cap ensure fill so opening a far week cannot walk unbounded history. */
export const MAX_ENSURE_FILL_DAYS = 364;
export interface GoalRunOptions {
  T: string; tz: string; source: 'tick' | 'manual' | 'ensure'; writePlanning: boolean;
  planningWeekStart?: string; horizonEnd?: string;
  // ensure_living is deliberately narrower than a normal engine run.
  livingStart?: string; onlyNullLiving?: boolean;
  // Recalculate non-overridden living for today..horizon so stale future goals match the new history.
  refreshUnlockedLiving?: boolean;
}

function localDate(value: string) {
  const date = DateTime.fromFormat(value, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
  if (!date.isValid || date.toFormat('yyyy-MM-dd') !== value) throw new Error('Invalid local date');
  return date;
}
export function addGoalDays(date: string, days: number): string {
  return localDate(date).plus({ days }).toFormat('yyyy-MM-dd');
}
export function goalHistoryWindow(T: string): { windowStart: string; windowEnd: string } {
  const date = localDate(T);
  // Sunday itself is not finished: strictly-before means seven days earlier.
  const windowEnd = addGoalDays(T, -(date.weekday === 7 ? 7 : date.weekday));
  return { windowStart: addGoalDays(windowEnd, -27), windowEnd };
}
export function goalDates(start: string, end: string): string[] {
  localDate(start); localDate(end);
  const dates: string[] = [];
  for (let date = start; date <= end; date = addGoalDays(date, 1)) dates.push(date);
  return dates;
}
export function defaultGoalHorizon(T: string): string {
  const nextSunday = addGoalDays(weekStartFor(T), 13);
  const monthEnd = localDate(T).endOf('month').toFormat('yyyy-MM-dd');
  return nextSunday > monthEnd ? nextSunday : monthEnd;
}
/** Finished days use actual sales; today/future days use the saved goal, never partial sales. */
export function historyStandIn(date: string, history: GoalHistory): number {
  if (date < history.today) return history.sales.get(date) ?? 0;
  return history.goals?.get(date) ?? 0;
}
export function goalForDate(D: string, locationId: string, history: GoalHistory): number {
  // Same helper as the popup. Future viewed days count back from D and may use Goal stand-ins.
  const closed = closedPredicate(history.closures);
  const values = finishedSameWeekdayHistory(D, history.today, 4, closed)
    .map(date => historyStandIn(date, history)).filter(sales => sales > 0);
  const dowAverage = values.length ? values.reduce((sum, sales) => sum + sales, 0) / values.length : 0;
  const lyDate = addGoalDays(D, -364);
  const holiday = getHolidayAwareComparison(D, lyDate);
  // Keep the existing same-holiday LY replacement, not just its weighting.
  const comparison = holiday.comparisonDate ?? lyDate;
  const ly = history.sales.get(comparison) ?? 0;
  return calculateDailyGoal(D, locationId, dowAverage, ly, holiday.lastYearWeight);
}
export function currentWeekAdjustment(T: string, rows: SalesDay[], goals: Map<string, number>): number {
  const weekStart = weekStartFor(T);
  const finished = rows.filter(row => row.sale_date >= weekStart && row.sale_date < T
    && Number(row.net_sales) > 0 && (goals.get(row.sale_date) ?? 0) > 0);
  if (!finished.length) return 1;
  const actual = finished.reduce((sum, row) => sum + Number(row.net_sales), 0);
  const target = finished.reduce((sum, row) => sum + (goals.get(row.sale_date) ?? 0), 0);
  return Math.max(0.8, Math.min(1.2, actual / target));
}
export function livingGoal(D: string, T: string, goal: number, adjustment: number): number {
  return Math.round(goal * (D >= T && D <= addGoalDays(weekStartFor(T), 6) ? adjustment : 1));
}
export function closedPredicate(closures: StoreClosures | null | undefined): ((date: string) => boolean) | undefined {
  if (!closures || (closures.oneOff.length === 0 && closures.holidayKeys.length === 0)) return undefined;
  return (date: string) => isDateClosed(date, closures);
}

function missingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST204') return true;
  return /does not exist|could not find the table|schema cache/i.test(error.message ?? '');
}

/** One store's marked full-day closures (location_closures + location_holiday_closures). Missing tables = none. */
export async function loadStoreClosures(supabase: any, locationId: string): Promise<StoreClosures> {
  const [one, hol] = await Promise.all([
    supabase.from('location_closures').select('closure_date, label').eq('location_id', locationId),
    supabase.from('location_holiday_closures').select('holiday_key').eq('location_id', locationId),
  ]);
  for (const res of [one, hol]) {
    if (res.error && !missingTable(res.error)) throw new Error(`Store closures: ${res.error.message}`);
  }
  return {
    oneOff: one.error ? [] : ((one.data ?? []) as { closure_date: string; label: string | null }[])
      .map(row => ({ closure_date: String(row.closure_date).slice(0, 10), label: row.label })),
    holidayKeys: hol.error ? [] : ((hol.data ?? []) as { holiday_key: string }[]).map(row => row.holiday_key).filter(isHolidayKey) as HolidayKey[],
  };
}

/** A stored projection counts as present only when it is a finite number above 0. */
function positive(value: unknown): boolean {
  return value != null && Number.isFinite(Number(value)) && Number(value) > 0;
}
/** Missing or $0 goal: override, living and planning are all null / <= 0. */
export function goalMissing(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return true;
  return !positive(row.override_projection) && !positive(row.living_projection) && !positive(row.initial_projection);
}

export async function loadGoalHistory(supabase: any, locationId: string, T: string, targets: string[]): Promise<GoalHistory> {
  const window = goalHistoryWindow(T); // kept for the run log only
  const closures = await loadStoreClosures(supabase, locationId);
  const closed = closedPredicate(closures);
  const dates = new Set<string>();
  for (const target of targets) {
    for (const day of finishedSameWeekdayHistory(target, T, 4, closed)) dates.add(day);
    const lyDate = addGoalDays(target, -364);
    dates.add(lyDate);
    const comparison = getHolidayAwareComparison(target, lyDate).comparisonDate;
    if (comparison) dates.add(comparison);
  }
  const sales = new Map<string, number>();
  const goals = new Map<string, number>();
  const overrides = new Map<string, number>();
  // Bounded batches keep arbitrarily distant scheduler requests below API limits.
  const all = [...dates];
  for (let i = 0; i < all.length; i += 200) {
    const { data, error } = await supabase.from('sales_cache')
      .select('sale_date, net_sales, override_projection, living_projection, initial_projection')
      .eq('location_id', locationId).in('sale_date', all.slice(i, i + 200));
    if (error) throw new Error(`Goal history: ${error.message}`);
    for (const row of data ?? []) {
      sales.set(row.sale_date, Number(row.net_sales) || 0);
      const goal = resolveGoal(row);
      if (goal > 0) goals.set(row.sale_date, goal);
      if (positive(row.override_projection)) overrides.set(row.sale_date, Number(row.override_projection));
    }
  }
  return { ...window, today: T, sales, closures, goals, overrides };
}

export async function runGoalEngine(supabase: any, locationId: string, options: GoalRunOptions) {
  const { T, source } = options;
  const tz = options.tz || await getLocationTimezone(supabase, locationId);
  const window = goalHistoryWindow(T);
  let adjustment = 1;
  let daysWritten = 0;
  let wrotePlanning = false;
  const log = async (error: string | null) => {
    const { error: logError } = await supabase.from('goal_engine_runs').upsert({
      location_id: locationId, local_run_date: T, source, ran_at: DateTime.utc().toISO(),
      wrote_planning: wrotePlanning, window_start: window.windowStart, window_end: window.windowEnd,
      week_adj: adjustment, days_written: daysWritten, error,
    }, { onConflict: 'location_id,local_run_date,source' });
    if (logError) throw new Error(`Goal run log: ${logError.message}`);
  };
  try {
    const posSource = await getActivePosSource(supabase, locationId);
    if (!posSource) throw new Error('No active POS for location');
    const start = options.livingStart && options.livingStart > T ? options.livingStart : T;
    const livingDates = goalDates(start, options.horizonEnd ?? defaultGoalHorizon(T));
    const shouldPlan = !options.onlyNullLiving && (options.writePlanning || localDate(T).weekday === 1);
    const planningStart = options.planningWeekStart ?? addGoalDays(weekStartFor(T), 7);
    const planningDates = shouldPlan ? goalDates(planningStart, addGoalDays(planningStart, 6)).filter(date => date >= T) : [];
    const finishedDates = goalDates(weekStartFor(T), addGoalDays(T, -1));
    const targets = [...new Set([...livingDates, ...planningDates, ...finishedDates])];
    const history = await loadGoalHistory(supabase, locationId, T, targets);
    if (!history.goals) history.goals = new Map();
    const goals = new Map<string, number>();
    for (const date of finishedDates) goals.set(date, goalForDate(date, locationId, history));
    const { data: finished, error: readError } = await supabase.from('sales_cache').select('sale_date, net_sales')
      .eq('location_id', locationId).gte('sale_date', weekStartFor(T)).lt('sale_date', T);
    if (readError) throw new Error(`Finished sales: ${readError.message}`);
    adjustment = currentWeekAdjustment(T, finished ?? [], goals);
    const isClosedDay = (date: string) => closedPredicate(history.closures)?.(date) === true;
    // ensure: read the stored goals once so only missing/$0 days are filled.
    const stored = new Map<string, Record<string, unknown>>();
    if (livingDates.length) {
      const { data: existing, error: existingError } = await supabase.from('sales_cache')
        .select('sale_date, override_projection, living_projection, initial_projection')
        .eq('location_id', locationId).in('sale_date', livingDates);
      if (existingError) throw new Error(`Stored goals: ${existingError.message}`);
      for (const row of existing ?? []) {
        stored.set(row.sale_date, row);
        const resolved = resolveGoal(row);
        if (resolved > 0) history.goals.set(row.sale_date, resolved);
        if (positive(row.override_projection)) history.overrides?.set(row.sale_date, Number(row.override_projection));
      }
    }
    // Chronological: each filled/rewritten day becomes the Goal stand-in for later same-weekdays.
    for (const date of livingDates) {
      // Marked closed days never get a projection written or backfilled.
      if (isClosedDay(date)) continue;
      const storedRow = stored.get(date);
      const override = positive(storedRow?.override_projection) ? Number(storedRow?.override_projection) : 0;
      if (options.refreshUnlockedLiving && override > 0) {
        history.goals.set(date, override);
        continue;
      }
      if (options.onlyNullLiving && !options.refreshUnlockedLiving && !goalMissing(storedRow)) continue;
      const value = livingGoal(date, T, goalForDate(date, locationId, history), adjustment);
      goals.set(date, value);
      const row = { location_id: locationId, sale_date: date, pos_source: posSource, living_projection: value };
      if (options.refreshUnlockedLiving) {
        const currentLiving = Number(storedRow?.living_projection);
        if (storedRow && Number.isFinite(currentLiving) && currentLiving === value) {
          history.goals.set(date, override > 0 ? override : value);
          continue;
        }
        if (!storedRow) {
          const { data: inserted, error } = await supabase.from('sales_cache')
            .upsert(row, { onConflict: 'location_id,sale_date', ignoreDuplicates: true }).select('sale_date');
          if (error) throw new Error(`Living insert: ${error.message}`);
          daysWritten += inserted?.length ?? 0;
        }
        const { data: updated, error: updateError } = await supabase.from('sales_cache')
          .update({ living_projection: value }).eq('location_id', locationId).eq('sale_date', date)
          .or('override_projection.is.null,override_projection.lte.0').select('sale_date');
        if (updateError) throw new Error(`Living refresh: ${updateError.message}`);
        daysWritten += updated?.length ?? 0;
        history.goals.set(date, value);
        continue;
      }
      if (options.onlyNullLiving) {
        // Atomic insert-ignore + conditional update protects a concurrent writer.
        const { data: inserted, error } = await supabase.from('sales_cache')
          .upsert(row, { onConflict: 'location_id,sale_date', ignoreDuplicates: true }).select('sale_date');
        if (error) throw new Error(`Living insert: ${error.message}`);
        const { data: updated, error: updateError } = await supabase.from('sales_cache')
          .update({ living_projection: value }).eq('location_id', locationId).eq('sale_date', date)
          .or('living_projection.is.null,living_projection.lte.0')
          .or('override_projection.is.null,override_projection.lte.0')
          .or('initial_projection.is.null,initial_projection.lte.0').select('sale_date');
        if (updateError) throw new Error(`Living fill: ${updateError.message}`);
        daysWritten += (inserted?.length ?? 0) + (updated?.length ?? 0);
      } else {
        const { error } = await supabase.from('sales_cache').upsert(row, { onConflict: 'location_id,sale_date' });
        if (error) throw new Error(`Living write: ${error.message}`);
        daysWritten++;
      }
      const storedOverride = history.overrides?.get(date) ?? 0;
      history.goals.set(date, storedOverride > 0 ? storedOverride : value);
    }
    for (const date of planningDates) {
      if (isClosedDay(date)) continue;
      const value = goals.get(date) ?? 0;
      const { data: inserted, error } = await supabase.from('sales_cache').upsert({
        location_id: locationId, sale_date: date, pos_source: posSource, initial_projection: value,
      }, { onConflict: 'location_id,sale_date', ignoreDuplicates: true }).select('sale_date');
      if (error) throw new Error(`Planning insert: ${error.message}`);
      const { data: updated, error: updateError } = await supabase.from('sales_cache')
        .update({ initial_projection: value }).eq('location_id', locationId).eq('sale_date', date)
        .is('initial_projection', null).select('sale_date');
      if (updateError) throw new Error(`Planning fill: ${updateError.message}`);
      if ((inserted?.length ?? 0) + (updated?.length ?? 0) > 0) wrotePlanning = true;
    }
    // ensure must only fill future Living: don't rewrite today's curve/pace.
    if (!options.onlyNullLiving) {
      const { data: hours, error } = await supabase.from('location_settings').select('hours_open, hours_close')
        .eq('location_id', locationId).maybeSingle();
      if (error) throw new Error(`Store hours: ${error.message}`);
      const hour = (value: unknown, fallback: number) => {
        const n = parseInt(String(value ?? '').split(':')[0], 10);
        return Number.isFinite(n) ? n : fallback;
      };
      await computeAndSavePace(supabase, { locationId, date: T, timezone: tz,
        openHour: hour(hours?.hours_open, 10), closeHour: hour(hours?.hours_close, 22) });
    }
    await log(null);
    return { locationId, T, windowStart: window.windowStart, windowEnd: window.windowEnd,
      adjustment, daysWritten, wrotePlanning };
  } catch (error) {
    await log(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export async function dailyGoalFromCache(supabase: any, locationId: string, targetDate: string): Promise<number> {
  const tz = await getLocationTimezone(supabase, locationId);
  const T = todayInTimezone(tz);
  const history = await loadGoalHistory(supabase, locationId, T, [targetDate]);
  return goalForDate(targetDate, locationId, history);
}

export async function ensureLivingWeek(supabase: any, locationId: string, weekStart: string) {
  localDate(weekStart);
  const tz = await getLocationTimezone(supabase, locationId);
  const T = todayInTimezone(tz);
  // Safety net (Jordan, Dec 25 2026): the current week OR any future week.
  if (weekStartFor(weekStart) !== weekStart || weekStart < weekStartFor(T)) {
    throw new Error('weekStart must be the current or a future Monday');
  }
  // Fill chronologically from today through the opened week's Sunday so later weeks
  // can use earlier weeks' projections. Past days are never written. Bound the walk.
  const weekEnd = addGoalDays(weekStart, 6);
  const capEnd = addGoalDays(T, MAX_ENSURE_FILL_DAYS);
  return runGoalEngine(supabase, locationId, {
    T, tz, source: 'ensure', writePlanning: false, onlyNullLiving: true,
    refreshUnlockedLiving: true,
    livingStart: T, horizonEnd: weekEnd < capEnd ? weekEnd : capEnd,
  });
}
