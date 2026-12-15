// RC-166 item 5 (Jordan, Dec 15 2026): "My Requests" on the Availability page shows the employee's own requests
// from ALL their stores, with an optional location filter (default All). Paid time off belongs to the store it was
// requested from (location_id); unpaid time off is person-level, so it is never hidden by a store filter and
// never labeled with a store.

import { isPaidTimeOffType } from "@/lib/paidTimeOffEligibility";

export const ALL_LOCATIONS = "all";

type Req = { location_id?: string | null; request_type?: string | null };

export function filterMyRequestsByLocation<T extends Req>(requests: T[], filter: string): T[] {
  if (!filter || filter === ALL_LOCATIONS) return requests;
  return requests.filter((r) => !isPaidTimeOffType(r.request_type) || r.location_id === filter);
}

export function myRequestStoreLabel(
  request: Req,
  names: { serverName?: string | null; myLocations?: { id: string; name: string }[] } = {},
): string | null {
  if (!isPaidTimeOffType(request.request_type) || !request.location_id) return null;
  const name = names.serverName || names.myLocations?.find((l) => l.id === request.location_id)?.name || null;
  return "Paid time off at " + (name || "another store");
}

/** Stores to offer in the filter: the person's stores plus any store a paid request of theirs points at. */
export function myRequestLocationOptions(
  requests: Req[],
  myLocations: { id: string; name: string }[] = [],
  serverNames: Record<string, string | null | undefined> = {},
): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const l of myLocations) if (l?.id) map.set(l.id, l.name);
  for (const r of requests) {
    if (!isPaidTimeOffType(r.request_type) || !r.location_id || map.has(r.location_id)) continue;
    map.set(r.location_id, serverNames[r.location_id] || "Another store");
  }
  return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
