/**
 * Time Tracking hours come ONLY from the server (public.labor_shifts.paid_hours,
 * the same rows payroll_hours / the payroll export read). The browser never
 * computes hours from punches on this screen — it only looks numbers up here.
 */
import { findShiftStartClockIns, sortPunchesForPairing } from '@/utils/payrollDayBucketing';
export interface LaborShiftHoursRow {
  clock_in_punch_id: string | null;
  paid_hours: number | string | null;
  resolved_zero?: boolean | null;
  /** Forgotten clock-out: the server used an estimated end time. */
  estimated?: boolean | null;
}

/** clock_in_punch_ids whose end time is a server estimate (display label only; hours unchanged). */
export function buildEstimatedSet(rows: LaborShiftHoursRow[] | null | undefined): Set<string> {
  const set = new Set<string>();
  (rows || []).forEach((r) => {
    if (r?.clock_in_punch_id && r.estimated && !r.resolved_zero) set.add(r.clock_in_punch_id);
  });
  return set;
}

/** True when any clock-in of this employee-day has an estimated end. */
export function dayHasEstimatedEnd(dayPunches: any[] | null | undefined, estimated: Set<string> | null | undefined): boolean {
  if (!estimated || estimated.size === 0) return false;
  return (dayPunches || []).some((p: any) => p?.punch_type === 'clock_in' && p.id && estimated.has(p.id));
}

/** clock_in_punch_id -> paid hours. Shifts a manager resolved to zero count 0 h, exactly like payroll_hours. */
export function buildShiftHoursMap(rows: LaborShiftHoursRow[] | null | undefined): Map<string, number> {
  const map = new Map<string, number>();
  (rows || []).forEach((r) => {
    if (!r?.clock_in_punch_id) return;
    const h = r.resolved_zero ? 0 : Number(r.paid_hours);
    map.set(r.clock_in_punch_id, Number.isFinite(h) ? h : 0);
  });
  return map;
}

/**
 * Server hours for one employee-day: the sum of paid_hours for that day's shift-start clock-ins.
 *  - number    = every shift that day is known to the server
 *  - null      = not loaded / failed / at least one shift missing (INCOMPLETE -> dash, never a partial sum)
 *  - undefined = the day has no shift-start clock-in at all (adds nothing to week/card totals)
 * A repeat Clock In tap right after a known clock-in (the server ignores it as a duplicate) does not
 * make the day incomplete.
 */
export function dayServerHours(dayPunches: any[] | null | undefined, map: Map<string, number> | null | undefined): number | null | undefined {
  if (!map) return null;
  const sorted = sortPunchesForPairing(((dayPunches || []) as any[]).filter((p: any) => p?.punch_time));
  const starts = findShiftStartClockIns(sorted);
  if (starts.length === 0) return undefined;
  let sum = 0;
  for (const start of starts) {
    if (start.id && map.has(start.id)) {
      sum += map.get(start.id)!;
      continue;
    }
    const prev = sorted[sorted.indexOf(start) - 1];
    const repeatTap = prev?.punch_type === 'clock_in' && prev.id && map.has(prev.id);
    if (!repeatTap) return null;
  }
  return sum;
}

/**
 * Week / card / day-list total: null (dash) when nothing is known or ANY day is incomplete (null);
 * days with no shift (undefined) are skipped.
 */
export function sumServerHours(values: (number | null | undefined)[]): number | null {
  let found = false;
  let sum = 0;
  for (const v of values) {
    if (v === undefined) continue;
    if (v === null) return null;
    found = true;
    sum += v;
  }
  return found ? sum : null;
}

/** Employee total over every day of the (unfiltered) card. */
export function cardServerHours(punchesByDay: Record<string, any[]> | null | undefined, map: Map<string, number> | null | undefined): number | null {
  if (!map) return null;
  return sumServerHours(Object.values(punchesByDay || {}).map((d) => dayServerHours(d, map)));
}

/**
 * Approval counts per business date from the SERVER shift list (labor_shifts rows): one per shift,
 * zero-hour shifts included; approved when every punch of the day bucket holding its clock-in is approved.
 */
export function approvalTallyByDate(
  serverRows: { clock_in_punch_id?: string | null; business_date?: string | null }[] | null | undefined,
  dayBuckets: any[][],
): Map<string, { total: number; approved: number }> {
  const dayByClockIn = new Map<string, any[]>();
  dayBuckets.forEach((dayPunches) => (dayPunches || []).forEach((p: any) => {
    if (p?.punch_type === 'clock_in' && p.id) dayByClockIn.set(p.id, dayPunches);
  }));
  const out = new Map<string, { total: number; approved: number }>();
  (serverRows || []).forEach((row) => {
    if (!row?.clock_in_punch_id || !row.business_date) return;
    const dayPunches = dayByClockIn.get(row.clock_in_punch_id);
    const tally = out.get(row.business_date) || { total: 0, approved: 0 };
    tally.total += 1;
    if (dayPunches && dayPunches.every((p: any) => !!p.approved_at)) tally.approved += 1;
    out.set(row.business_date, tally);
  });
  return out;
}

export const formatHours = (h: number | null | undefined, digits = 1): string => (h == null ? '—' : h.toFixed(digits));

/** Suffix for the employee header total when any day/employee/flag filter is on. */
export function headerHoursSuffix(filters: { employee?: string; day?: string; flag?: string }): string | null {
  const on = [filters.employee, filters.day, filters.flag].some((f) => f != null && f !== 'all');
  return on ? 'period total' : null;
}

const POS_NAMES: Record<string, string> = { toast: 'Toast', aloha: 'Aloha', qubeyond: 'QU', clover: 'Clover' };

/** Note for stores whose labor comes from the POS (labor_source_for <> 'punch_clock'); null otherwise. */
export function posLaborNote(source: string | null | undefined): string | null {
  if (!source || source === 'punch_clock') return null;
  return `Hours for this store come from ${POS_NAMES[source] ?? source} (see Labor)`;
}
