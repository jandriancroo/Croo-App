/**
 * Salary store split (RC-123 v2): the ONE client rule for dividing a salary between stores.
 * All math is in tenths of a percent (integers), so 33.3 / 33.3 / 33.4 is exactly 100 with no float drift.
 * The server (public.save_employee_salary + employee_salary_split) re-checks: each share > 0, total exactly 100.
 */
export interface SplitRow {
  location_id: string;
  /** As typed / shown, e.g. "33.3". */
  percentage: string;
}

const TOTAL = 1000; // 100.0% in tenths

/** "33.3" -> 333; "50" -> 500; anything else (blank, 2+ decimals, negative, text) -> null. */
export function toTenths(value: string): number | null {
  const s = value.trim();
  if (!/^\d{1,3}(\.\d)?$/.test(s) && !/^\d{1,3}\.$/.test(s)) return null;
  return Math.round(parseFloat(s) * 10);
}

/** 333 -> "33.3"; 500 -> "50". */
export function fromTenths(tenths: number): string {
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

/** Even split, last store takes what's left: 3 stores -> 33.3 / 33.3 / 33.4. */
export function evenSplit(locationIds: string[]): SplitRow[] {
  return spread(locationIds, TOTAL);
}

function spread(ids: string[], tenths: number): SplitRow[] {
  const n = ids.length;
  if (n === 0) return [];
  const base = Math.floor(tenths / n);
  return ids.map((id, i) => ({ location_id: id, percentage: fromTenths(i === n - 1 ? tenths - base * (n - 1) : base) }));
}

/**
 * Typing a share on one store auto-fills the others: what's left (100 - typed) is split evenly across the
 * other stores, the last of them taking the remainder, so the total is always exactly 100.
 * While the typed value isn't a usable number (blank, "4.", over 100) the other stores are left as they are.
 */
export function autoFillSplit(rows: SplitRow[], editedId: string, typed: string): SplitRow[] {
  const next = rows.map((r) => (r.location_id === editedId ? { ...r, percentage: typed } : r));
  const t = toTenths(typed);
  if (t == null || t > TOTAL || typed.trim().endsWith('.')) return next;
  const others = next.filter((r) => r.location_id !== editedId).map((r) => r.location_id);
  if (others.length === 0) return next;
  const filled = new Map(spread(others, TOTAL - t).map((r) => [r.location_id, r.percentage]));
  return next.map((r) => (filled.has(r.location_id) ? { ...r, percentage: filled.get(r.location_id)! } : r));
}

export function splitTotalTenths(rows: SplitRow[]): number | null {
  let total = 0;
  for (const r of rows) {
    const t = toTenths(r.percentage);
    if (t == null) return null;
    total += t;
  }
  return total;
}

/** Plain-language problem with the split, or null when it can be saved. */
export function splitError(rows: SplitRow[]): string | null {
  if (rows.length === 0) return 'Pick at least one store for the salary';
  if (new Set(rows.map((r) => r.location_id)).size !== rows.length) return 'Each store can only be listed once';
  for (const r of rows) {
    const t = toTenths(r.percentage);
    if (t == null || r.percentage.trim().endsWith('.')) return 'Use a number with at most 1 decimal, like 33.3';
    if (t <= 0) return 'Each store in the split needs more than 0%';
    if (t > TOTAL) return 'A store can take at most 100%';
  }
  const total = splitTotalTenths(rows)!;
  if (total !== TOTAL) return `Shares must add up to exactly 100% (now ${fromTenths(total)}%)`;
  return null;
}

/** RPC payload for save_employee_salary(_splits). */
export function toRpcSplits(rows: SplitRow[]): { location_id: string; percentage: number }[] {
  return rows.map((r) => ({ location_id: r.location_id, percentage: toTenths(r.percentage)! / 10 }));
}

/** Server split rows (numeric percentages like 33.30) -> editor rows ("33.3"). */
export function fromServerSplits(rows: { location_id: string; percentage: number | string }[]): SplitRow[] {
  return rows.map((r) => ({ location_id: r.location_id, percentage: fromTenths(Math.round(Number(r.percentage) * 10)) }));
}

/**
 * Stores change on someone's profile while they're salaried: the split to offer.
 * Added stores join and everyone is re-divided evenly; removed stores drop out (their share ends from the
 * change date) and the stores left are re-divided evenly. Nothing left -> even over every store they keep.
 */
export function splitAfterStoreChange(current: string[], added: string[], removed: string[], keptStores: string[]): SplitRow[] {
  const gone = new Set(removed);
  const ids = [...current, ...added.filter((a) => !current.includes(a))].filter((id) => !gone.has(id) && keptStores.includes(id));
  return evenSplit(ids.length > 0 ? ids : keptStores.filter((id) => !gone.has(id)));
}
