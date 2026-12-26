// Daily Pulse (daily_summary) + Weekly Summary labor: read the ONE server labor
// source, public._store_labor(location, date, live), instead of summing raw
// labor_cache rows. _store_labor is what get_store_labor (dashboard / Theo) uses,
// and it adds salaried staff's daily salary share (_salary_labor_adjustment),
// which labor_cache never holds.
//
// labor_cache rows are still read by the caller for the source badge and the
// empty-labor wording; they are only the fallback here when the RPC fails.

export interface LaborTotals {
  hours: number;
  cost: number;
}

export interface ResolvedLabor extends LaborTotals {
  /** "server" = _store_labor answered; "labor_cache" = RPC failed, old sum used. */
  via: "server" | "labor_cache";
}

type CacheRow = { labor_date?: string | null; labor_hours?: unknown; labor_cost?: unknown };

const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Old behavior: sum every labor_cache row (all sources) for the day / range. */
export function sumLaborCache(rows: CacheRow[] | null | undefined): LaborTotals {
  let hours = 0;
  let cost = 0;
  for (const r of rows || []) {
    hours += num(r?.labor_hours);
    cost += num(r?.labor_cost);
  }
  return { hours, cost };
}

/**
 * Reads _store_labor(data, error) into totals.
 * Returns null when the call failed or gave no usable row (caller falls back).
 * A row with NULL hours / cost (no labor recorded) is a real answer: 0 / 0.
 */
export function parseStoreLabor(data: unknown, error: unknown): LaborTotals | null {
  if (error) return null;
  const row: any = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  if (!("hours" in row) && !("cost" in row)) return null;
  return { hours: num(row.hours), cost: num(row.cost) };
}

/** Calls _store_labor for one store/date with the service-role client. Never throws. */
export async function fetchStoreLabor(
  supabase: any,
  locationId: string,
  date: string,
  tag = "PULSE",
): Promise<LaborTotals | null> {
  try {
    const { data, error } = await supabase.rpc("_store_labor", {
      _location_id: locationId,
      _date: date,
      _live: false,
    });
    const parsed = parseStoreLabor(data, error);
    if (!parsed) {
      console.error(`[${tag}] _store_labor failed for ${locationId} ${date}; falling back to labor_cache:`, (error as any)?.message ?? "no row returned");
    }
    return parsed;
  } catch (e: any) {
    console.error(`[${tag}] _store_labor threw for ${locationId} ${date}; falling back to labor_cache:`, e?.message ?? e);
    return null;
  }
}

/** Server labor when available, else the labor_cache sum. */
export function resolveLabor(server: LaborTotals | null, cacheRows: CacheRow[] | null | undefined): ResolvedLabor {
  if (server) return { hours: server.hours, cost: server.cost, via: "server" };
  const c = sumLaborCache(cacheRows);
  return { hours: c.hours, cost: c.cost, via: "labor_cache" };
}

/**
 * Daily Pulse Labor box: when the server labor has real hours or dollars
 * (e.g. salary-only day with no labor_cache labor), never replace the numbers
 * with the empty-labor message. Badge and every other case unchanged.
 */
export function keepLaborNumbersWhenPresent<T extends { emptyMessage: string | null }>(box: T, labor: LaborTotals): T {
  if (box.emptyMessage && (labor.cost > 0 || labor.hours > 0)) return { ...box, emptyMessage: null };
  return box;
}

export interface WeekLabor {
  hours: number;
  cost: number;
  byDate: Record<string, LaborTotals>;
  /** Dates that fell back to labor_cache because _store_labor failed. */
  fallbackDates: string[];
}

/**
 * Weekly summary: one _store_labor call per date in the week (Promise.all).
 * A date whose RPC fails uses that date's labor_cache rows (summed), so one bad
 * day never drops the email or zeroes a day that had cache labor.
 */
export async function loadWeekLabor(
  supabase: any,
  locationId: string,
  dates: string[],
  cacheRows: CacheRow[] | null | undefined,
): Promise<WeekLabor> {
  const server = await Promise.all(dates.map((d) => fetchStoreLabor(supabase, locationId, d, "WEEKLY-SUMMARY")));
  const byDate: Record<string, LaborTotals> = {};
  const fallbackDates: string[] = [];
  let hours = 0;
  let cost = 0;
  dates.forEach((d, i) => {
    let t = server[i];
    if (!t) {
      t = sumLaborCache((cacheRows || []).filter((r) => r?.labor_date === d));
      fallbackDates.push(d);
    }
    // Keep the old per-day table rule: a day with no labor_cache row showed "—".
    // Only add a day that had no cache row when the server labor is above zero (salary-only day).
    const hadCacheRow = (cacheRows || []).some((r) => r?.labor_date === d);
    if (hadCacheRow || t.hours > 0 || t.cost > 0) byDate[d] = { hours: t.hours, cost: t.cost };
    hours += t.hours;
    cost += t.cost;
  });
  return { hours, cost, byDate, fallbackDates };
}
