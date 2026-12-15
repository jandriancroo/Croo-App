// RC-147 blackout warning for approvers (Ryan, Dec 15 2026).
// Rule (Jordan): if ANY store the person currently works at (same org) has a blackout date inside the
// request, warn the approving manager and name the store and dates. Warn only — approving stays allowed,
// same as today's single-store behavior (approval never checked blackouts; the employee's request form warns).
// Source: 0163 time_off_request_store_info. Fallback when it's not applied: this store's blackout dates only.

import { supabase } from "@/integrations/supabase/client";
import { fetchTimeOffStoreInfo, type BlackoutHit } from "@/lib/multiStoreTimeOff";

export type { BlackoutHit };

/** Every yyyy-MM-dd day from start to end (inclusive); just start when end is missing or earlier. */
export function requestDays(start: string, end?: string | null): string[] {
  const days: string[] = [];
  const s = new Date(start + "T12:00:00Z");
  const e = new Date((end && end >= start ? end : start) + "T12:00:00Z");
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return [start];
  for (let d = s; d <= e && days.length < 400; d = new Date(d.getTime() + 86400000)) days.push(d.toISOString().slice(0, 10));
  return days;
}

export function blackoutHitFor(
  location: { id: string; name: string },
  blackoutDates: string[] | null | undefined,
  start: string,
  end?: string | null,
): BlackoutHit | null {
  const days = new Set(requestDays(start, end));
  const dates = Array.from(new Set((blackoutDates || []).filter((d) => days.has(d)))).sort();
  return dates.length ? { locationId: location.id, locationName: location.name, dates } : null;
}

const fmtDay = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Sewell: Dec 24, Dec 25" — one line per store. */
export function blackoutLines(hits: BlackoutHit[]): string[] {
  return hits.map((h) => h.locationName + ": " + h.dates.map(fmtDay).join(", "));
}

export async function findBlackoutConflicts(
  request: { id?: string | null; start_date?: string | null; end_date?: string | null },
  currentLocation: { id: string; name: string } | null | undefined,
): Promise<BlackoutHit[]> {
  if (request.id) {
    const info = await fetchTimeOffStoreInfo([request.id]);
    const row = info?.[request.id];
    if (row) return row.blackouts;
  }
  // Fallback (0163 not applied / not returned): the store being viewed, like the request form does.
  if (!currentLocation?.id || !request.start_date) return [];
  try {
    const { data, error } = await supabase
      .from("location_settings")
      .select("blackout_dates")
      .eq("location_id", currentLocation.id)
      .maybeSingle();
    if (error || !data) return [];
    const hit = blackoutHitFor(currentLocation, (data as { blackout_dates?: string[] | null }).blackout_dates, request.start_date, request.end_date);
    return hit ? [hit] : [];
  } catch {
    return [];
  }
}
