// Time-off approval chain — client side (Ryan, Dec 14 2026).
// The rule itself lives in ONE place: the database function can_review_availability_request (migration 0155).
// The app asks the database through the RPC availability_review_permissions, so the UI and the
// server guard can never disagree. This file only fetches and looks up those answers.

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface ReviewPermission {
  canReview: boolean;
  hint: string | null;
}

export type ReviewPermissionMap = Record<string, ReviewPermission>;

/**
 * Ask the server which of these requests the signed-in user may approve/deny.
 * Returns null when the answer isn't available (e.g. migration 0155 not applied yet);
 * callers then keep today's behavior and the server stays the final check.
 */
export async function fetchReviewPermissions(requestIds: string[]): Promise<ReviewPermissionMap | null> {
  const ids = Array.from(new Set(requestIds.filter(Boolean)));
  if (ids.length === 0) return {};
  try {
    const { data, error } = await (supabase.rpc as any)("availability_review_permissions", { _request_ids: ids });
    if (error || !Array.isArray(data)) return null;
    const map: ReviewPermissionMap = {};
    for (const row of data as { request_id: string; can_review: boolean; hint: string | null }[]) {
      map[row.request_id] = { canReview: !!row.can_review, hint: row.hint ?? null };
    }
    return map;
  } catch {
    return null;
  }
}

/** Unknown (not loaded / RPC missing / request not returned) = allowed, same as before this change. */
export function canReviewRequest(map: ReviewPermissionMap | null, requestId: string | null | undefined): boolean {
  if (!map || !requestId) return true;
  const p = map[requestId];
  return p ? p.canReview : true;
}

export function reviewHint(map: ReviewPermissionMap | null, requestId: string | null | undefined): string | null {
  if (!map || !requestId) return null;
  const p = map[requestId];
  return p && !p.canReview ? p.hint : null;
}

/** Loads review permissions for a list of requests and reloads when the ids or refreshKey change. */
export function useAvailabilityReviewPermissions(requestIds: string[], enabled: boolean, refreshKey?: unknown) {
  const key = useMemo(() => Array.from(new Set(requestIds.filter(Boolean))).sort().join(","), [requestIds]);
  const [permissions, setPermissions] = useState<ReviewPermissionMap | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!enabled) {
      setPermissions(null);
      return;
    }
    fetchReviewPermissions(key ? key.split(",") : []).then((m) => {
      if (!cancelled) setPermissions(m);
    });
    return () => {
      cancelled = true;
    };
  }, [key, enabled, refreshKey]);

  return permissions;
}

/** Postgres error text from the 0155 guard, or null if it's some other error. */
export function reviewChainErrorMessage(error: unknown): string | null {
  const e = error as { code?: string; message?: string } | null;
  if (!e || e.code !== "42501" || !e.message) return null;
  return e.message;
}
