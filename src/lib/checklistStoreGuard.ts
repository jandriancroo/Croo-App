/**
 * Wrong-store guard for store-owned checklist records (Dec 21 2026, Krissy / Mullica Hill).
 *
 * A record that belongs to one store (non-null location_id) must not open while a
 * DIFFERENT store is selected in the location switcher. Org-wide / shared records
 * (location_id null) are never blocked, and nothing is blocked while either side
 * is still loading.
 */
export function isWrongStoreRecord(
  recordLocationId: string | null | undefined,
  currentLocationId: string | null | undefined,
): boolean {
  if (!recordLocationId || !currentLocationId) return false;
  return recordLocationId !== currentLocationId;
}
