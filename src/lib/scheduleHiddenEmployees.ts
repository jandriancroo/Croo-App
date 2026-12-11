import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * RC-115 "Hide employee this week" (Schedule).
 *
 * Purely a view preference for the manager's own browser: which employee rows are hidden on the
 * Schedule grid for one store + one week. Stored in localStorage only — no database, no shifts,
 * no labor totals are touched. Other managers/devices never see it.
 *
 * Key: croo-schedule-hidden-employees:v1:<locationId>:<weekStart YYYY-MM-DD>
 */
const PREFIX = "croo-schedule-hidden-employees:v1:";

export function hiddenEmployeesStorageKey(
  locationId: string | null | undefined,
  weekStart: string | null | undefined,
): string | null {
  if (!locationId || !weekStart || !/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return null;
  return `${PREFIX}${locationId}:${weekStart}`;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readHiddenEmployees(key: string | null): string[] {
  if (!key) return [];
  try {
    const raw = storage()?.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0)));
  } catch {
    return [];
  }
}

export function writeHiddenEmployees(key: string | null, ids: string[]): void {
  if (!key) return;
  try {
    const s = storage();
    if (!s) return;
    if (ids.length === 0) s.removeItem(key);
    else s.setItem(key, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Private mode / quota / blocked storage: the in-memory view still updates for this page load.
  }
}

// Tiny shared store so the popover, the grid and the "{count} hidden" pill stay in sync.
const cache = new Map<string, string[]>();
const listeners = new Set<() => void>();
const EMPTY: string[] = [];

function snapshot(key: string | null): string[] {
  if (!key) return EMPTY;
  let v = cache.get(key);
  if (!v) {
    v = readHiddenEmployees(key);
    cache.set(key, v);
  }
  return v;
}

function update(key: string | null, next: string[]) {
  if (!key) return;
  writeHiddenEmployees(key, next);
  cache.set(key, next.length === 0 ? EMPTY : next);
  listeners.forEach((cb) => cb());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null) cache.clear();
    else if (e.key.startsWith(PREFIX)) cache.delete(e.key);
    else return;
    cb();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** Test helper: forget cached reads (e.g. after seeding localStorage directly). */
export function resetHiddenEmployeesCache() {
  cache.clear();
  listeners.forEach((cb) => cb());
}

export function useScheduleHiddenEmployees(locationId: string | null | undefined, weekStart: string | null | undefined) {
  const key = hiddenEmployeesStorageKey(locationId, weekStart);
  const ids = useSyncExternalStore(
    subscribe,
    () => snapshot(key),
    () => EMPTY,
  );
  const hiddenIds = useMemo(() => new Set(ids), [ids]);
  const hideEmployee = useCallback(
    (employeeId: string) => {
      if (!employeeId) return;
      const cur = snapshot(key);
      if (cur.includes(employeeId)) return;
      update(key, [...cur, employeeId]);
    },
    [key],
  );
  const showEmployee = useCallback(
    (employeeId: string) => {
      const cur = snapshot(key);
      if (!cur.includes(employeeId)) return;
      update(key, cur.filter((id) => id !== employeeId));
    },
    [key],
  );
  const showAll = useCallback(() => update(key, []), [key]);
  return { hiddenIds, hideEmployee, showEmployee, showAll };
}
