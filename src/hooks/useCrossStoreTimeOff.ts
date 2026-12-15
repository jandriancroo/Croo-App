// RC-147: time-off requests the people on THIS store's schedule submitted at their OTHER stores (Ryan, Dec 15 2026).
// Same filter as the schedule's own time-off read (unpaid, pending or approved, inside the week), plus
// "submitted somewhere else". Which rows come back is decided by the database (0162 SELECT policy, same org).
// Fails soft: any error returns an empty list, so the schedule shows exactly what it showed before.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { chunk } from "@/lib/multiStoreTimeOff";

export const CROSS_STORE_TIME_OFF_KEY = "cross-store-time-off";

export async function fetchCrossStoreTimeOff(locationId: string, userIds: string[], weekStart: string, weekEnd: string): Promise<any[]> {
  const out: any[] = [];
  for (const part of chunk(userIds)) {
    try {
      const { data, error } = await supabase
        .from("availability_requests")
        .select("*")
        .in("user_id", part)
        .neq("location_id", locationId)
        .eq("request_type", "unpaid")
        .in("status", ["pending", "approved"])
        .lte("start_date", weekEnd)
        .or(`end_date.gte.${weekStart},and(end_date.is.null,start_date.gte.${weekStart})`);
      if (error || !data) continue;
      out.push(...data);
    } catch {
      // keep going; this part just adds nothing
    }
  }
  return out;
}

const EMPTY: any[] = [];

export function useCrossStoreTimeOff(locationId: string | null | undefined, userIds: string[], weekStart: string, weekEnd: string) {
  const ids = useMemo(() => [...new Set(userIds.filter((id) => id && id !== "unassigned"))].sort(), [userIds]);
  const { data } = useQuery({
    // Under "schedule" so the quick approve / deny refresh (invalidate ["schedule"]) reloads it too.
    queryKey: ["schedule", CROSS_STORE_TIME_OFF_KEY, locationId, weekStart, weekEnd, ids],
    enabled: !!locationId && ids.length > 0 && !!weekStart && !!weekEnd,
    staleTime: 60 * 1000,
    queryFn: () => fetchCrossStoreTimeOff(locationId!, ids, weekStart, weekEnd),
  });
  return data ?? EMPTY;
}
