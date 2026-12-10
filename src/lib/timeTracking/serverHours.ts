/**
 * Time Tracking hours come ONLY from the server (public.labor_shifts.paid_hours,
 * the same rows payroll_hours / the payroll export read). The browser never
 * computes hours from punches on this screen — it only looks numbers up here.
 */
export interface LaborShiftHoursRow {
  clock_in_punch_id: string | null;
  paid_hours: number | string | null;
  resolved_zero?: boolean | null;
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
 * Server hours for one employee-day: the sum of paid_hours for that day's clock-in
 * punches the server knows. null = not loaded / failed / server has no shift for it (shown as a dash).
 */
export function dayServerHours(dayPunches: any[] | null | undefined, map: Map<string, number> | null | undefined): number | null {
  if (!map) return null;
  let found = false;
  let sum = 0;
  (dayPunches || []).forEach((p: any) => {
    if (p?.punch_type !== 'clock_in' || !p.id || !map.has(p.id)) return;
    found = true;
    sum += map.get(p.id)!;
  });
  return found ? sum : null;
}

/** Sum of known values; null only when nothing is known. */
export function sumServerHours(values: (number | null | undefined)[]): number | null {
  let found = false;
  let sum = 0;
  values.forEach((v) => {
    if (v == null) return;
    found = true;
    sum += v;
  });
  return found ? sum : null;
}

/** Employee total over every day of the (unfiltered) card. */
export function cardServerHours(punchesByDay: Record<string, any[]> | null | undefined, map: Map<string, number> | null | undefined): number | null {
  if (!map) return null;
  return sumServerHours(Object.values(punchesByDay || {}).map((d) => dayServerHours(d, map)));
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
