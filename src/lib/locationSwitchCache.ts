import type { QueryClient } from '@tanstack/react-query';

/**
 * Store-scoped React Query caches cleared when the active store changes.
 * First element of the query key. Kept as an explicit list so auth, role,
 * profile, picker and other user/global caches are never touched.
 */
export const LOCATION_SCOPED_QUERY_PREFIXES: readonly string[] = [
  'schedule', 'schedule-stable', 'users', 'shifts', 'sales', 'labor',
  'checklists', 'inventory', 'user-data-cubes', 'sales-cache-today',
  'sales-cache-wtd', 'location-hours-today', 'org-logo', 'time-tracking',
  'time-punches', 'shift-flags', 'payroll', 'temporary-tasks', 'logbook', 'catering',
  'certifications', 'holidays', 'events', 'availability', 'user-checklists',
  'checklist-submissions', 'labor-cache', 'shift-templates', 'hiring',
  'completion-history', 'submission-stats', 'completed-temp-tasks',
  'location-timezone', 'ovation-reviews',
  // Dec 21 2026: dashboard + checklist caches that were not on the old list.
  'dashboard-checklists', 'dashboard-widgets', 'checklist-completion',
  'checklist-completion-alerts', 'checklist-heatmap', 'manager-dash-checklists',
  'manager-dash-tasks', 'logbook-alerts', 'assigned-temp-tasks',
  'assigned-catering-orders', 'today-event-tasks', 'event-daily-tasks',
];

const containsId = (value: unknown, id: string): boolean => {
  if (value === id) return true;
  if (Array.isArray(value)) return value.some((v) => containsId(v, id));
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).some((v) => containsId(v, id));
  return false;
};

/** True when a cached query belongs to the store being left (or is store-scoped by prefix). */
export function isPreviousStoreQuery(
  queryKey: readonly unknown[],
  previousLocationId: string | null | undefined,
): boolean {
  if (previousLocationId && containsId(queryKey, previousLocationId)) return true;
  return LOCATION_SCOPED_QUERY_PREFIXES.some((prefix) => queryKey[0] === prefix);
}

/**
 * Called by the location switcher when the active store changes to a DIFFERENT store.
 * Cancels in-flight reads for the old store and drops its cached data so nothing from
 * the previous store can show in the new store's view. Does nothing when there was no
 * previous store or the store did not change. Never touches localStorage/sessionStorage
 * (auth session, paired punch device, tablet session, current location keys stay as is).
 */
export function flushStoreScopedQueries(
  queryClient: QueryClient,
  previousLocationId: string | null | undefined,
  nextLocationId: string | null | undefined,
): boolean {
  if (!previousLocationId || !nextLocationId || previousLocationId === nextLocationId) return false;
  const predicate = (query: { queryKey: readonly unknown[] }) =>
    isPreviousStoreQuery(query.queryKey, previousLocationId);
  void queryClient.cancelQueries({ predicate });
  queryClient.removeQueries({ predicate });
  return true;
}

/**
 * placeholderData helper: keep showing the previous data only while it came from the
 * SAME store (same-store refetch, e.g. date/timezone change). When the store in the key
 * changed, return undefined so the previous store's data never flashes in the new store.
 */
export function keepPreviousDataForSameStore<T>(storeId: string | null | undefined) {
  return (previousData: T | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined): T | undefined => {
    if (previousData === undefined || !previousQuery || !storeId) return undefined;
    return containsId(previousQuery.queryKey, storeId) ? previousData : undefined;
  };
}
