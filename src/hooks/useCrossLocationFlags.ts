// Cross-store double-booking flags (Ryan, Dec 15 2026).
// Single source of truth: the read-only server function cross_location_shift_flags (migration 0158).
// It returns only employee id, date, other store name, start/end and published-or-draft, for
// other stores in the SAME org, and only for callers with access to this location.

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface CrossLocationFlag {
  user_id: string;
  shift_date: string;
  location_name: string;
  start_time: string;
  end_time: string;
  is_published: boolean;
  /** 0159: paid hours of this other-store shift under ITS OWN store's meal rules (server-computed). */
  paid_hours?: number | string | null;
}

export const crossLocationFlagsKey = (locationId: string | undefined, start: string, end: string) =>
  ["cross-location-flags", locationId, start, end];

export async function fetchCrossLocationFlags(locationId: string, start: string, end: string): Promise<CrossLocationFlag[]> {
  const { data, error } = await (supabase.rpc as any)("cross_location_shift_flags", {
    _location_id: locationId,
    _start_date: start,
    _end_date: end,
  });
  // Missing function (migration not applied yet) or an access error: no flags, never a broken grid.
  if (error || !Array.isArray(data)) return [];
  return data as CrossLocationFlag[];
}

export function useCrossLocationFlags(locationId: string | undefined, start: string, end: string, enabled = true) {
  const { data } = useQuery({
    queryKey: crossLocationFlagsKey(locationId, start, end),
    queryFn: () => fetchCrossLocationFlags(locationId!, start, end),
    enabled: !!locationId && !!start && !!end && enabled,
    staleTime: 60_000,
  });
  return data ?? [];
}

/** "12:00:00" -> "12", "18:30:00" -> "6:30" (grid flag style, mockup "12–6"). */
export function shortHour(time: string): string {
  const [hStr, mStr] = time.split(":");
  const h = parseInt(hStr, 10);
  const display = h % 12 || 12;
  return mStr && mStr !== "00" ? display + ":" + mStr : String(display);
}

/** "12:00:00" -> "12:00p" (details card style, mockup). */
export function shortClock(time: string): string {
  const [hStr, mStr] = time.split(":");
  const h = parseInt(hStr, 10);
  return (h % 12 || 12) + ":" + (mStr ?? "00") + (h >= 12 ? "p" : "a");
}

export function flagLabel(flag: CrossLocationFlag): string {
  return flag.location_name + " " + shortHour(flag.start_time) + "–" + shortHour(flag.end_time);
}

const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Minutes range of a shift; an overnight shift (end <= start) runs past midnight. */
function range(start: string, end: string): [number, number] {
  const s = minutes(start);
  let e = minutes(end);
  if (e <= s) e += 24 * 60;
  return [s, e];
}

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86_400_000);

/** Does a shift [start,end] on date overlap this other-store flag (handles overnight on either side)? */
export function shiftOverlapsFlag(
  date: string,
  start: string | null | undefined,
  end: string | null | undefined,
  flag: CrossLocationFlag,
): boolean {
  if (!start || !end) return flag.shift_date === date;
  const diff = dayDiff(flag.shift_date, date); // flag day relative to the shift day
  if (diff < -1 || diff > 1) return false;
  const [s1, e1] = range(start, end);
  let [s2, e2] = range(flag.start_time, flag.end_time);
  s2 += diff * 24 * 60;
  e2 += diff * 24 * 60;
  return s1 < e2 && e1 > s2;
}

export function flagsForCell(flags: CrossLocationFlag[], userId: string, date: string): CrossLocationFlag[] {
  return flags.filter((f) => f.user_id === userId && f.shift_date === date);
}

/** Conflict rows for the existing "Scheduling Conflict Detected" dialog (warn-only). */
export interface CrossLocationConflict {
  kind: "cross_location";
  employeeName: string;
  date: string;
  locationName: string;
  startTime: string;
  endTime: string;
  isPublished: boolean;
}

export function crossLocationConflicts(
  flags: CrossLocationFlag[],
  userId: string,
  dates: string[],
  times: { start_time?: string | null; end_time?: string | null } | null | undefined,
  employeeName: string,
): CrossLocationConflict[] {
  if (!userId || userId === "unassigned") return [];
  const out: CrossLocationConflict[] = [];
  for (const date of dates) {
    for (const f of flags) {
      if (f.user_id !== userId) continue;
      if (!shiftOverlapsFlag(date, times?.start_time, times?.end_time, f)) continue;
      out.push({
        kind: "cross_location",
        employeeName,
        date,
        locationName: f.location_name,
        startTime: f.start_time,
        endTime: f.end_time,
        isPublished: f.is_published,
      });
    }
  }
  return out;
}
