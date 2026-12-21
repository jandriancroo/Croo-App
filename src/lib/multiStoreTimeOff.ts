// RC-147 multi-store time off — client helpers (Ryan, Dec 15 2026).
// Design (Jordan, Dec 15): one person-keyed availability_requests row. Which stores a request covers is
// worked out at read time from the requester's store assignments (user_locations), same org only.
// The database decides who can see / approve (0162 policies); the app only asks and labels.
//
// Everything here FAILS SOFT: if 0162 / 0163 are not applied yet, the new reads return nothing extra
// and the screens behave exactly like the single-store version.

import { supabase } from "@/integrations/supabase/client";

export interface BlackoutHit {
  locationId: string;
  locationName: string;
  /** yyyy-MM-dd blackout dates inside the request. */
  dates: string[];
}

export interface TimeOffStoreInfo {
  requestId: string;
  submittedLocationId: string | null;
  submittedLocationName: string | null;
  decidedAction: "approved" | "denied" | null;
  decidedByName: string | null;
  decisionLocationId: string | null;
  decisionLocationName: string | null;
  decidedAt: string | null;
  blackouts: BlackoutHit[];
}

export type TimeOffStoreInfoMap = Record<string, TimeOffStoreInfo>;

/** PostgREST / Postgres "that function (or its new argument list) doesn't exist" — i.e. migration not applied. */
export function isMissingDbFunction(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === "PGRST202" || e.code === "42883") return true;
  return typeof e.message === "string" && /could not find the function/i.test(e.message);
}

function toBlackouts(raw: unknown): BlackoutHit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b: any) => ({
      locationId: String(b?.location_id ?? ""),
      locationName: String(b?.location_name ?? "Another store"),
      dates: Array.isArray(b?.dates) ? b.dates.map(String).sort() : [],
    }))
    .filter((b) => b.dates.length > 0);
}

/**
 * Store names, decision and blackouts for these requests (0163 time_off_request_store_info).
 * Returns null when the function isn't available (migration not applied, network error):
 * callers keep the single-store behavior.
 */
export async function fetchTimeOffStoreInfo(requestIds: string[]): Promise<TimeOffStoreInfoMap | null> {
  const ids = Array.from(new Set(requestIds.filter(Boolean)));
  if (ids.length === 0) return {};
  const map: TimeOffStoreInfoMap = {};
  try {
    for (let i = 0; i < ids.length; i += 500) {
      const { data, error } = await (supabase.rpc as any)("time_off_request_store_info", { _request_ids: ids.slice(i, i + 500) });
      if (error || !Array.isArray(data)) return null;
      for (const row of data as any[]) {
        map[row.request_id] = {
          requestId: row.request_id,
          submittedLocationId: row.submitted_location_id ?? null,
          submittedLocationName: row.submitted_location_name ?? null,
          decidedAction: row.decided_action === "approved" || row.decided_action === "denied" ? row.decided_action : null,
          decidedByName: row.decided_by_name ?? null,
          decisionLocationId: row.decision_location_id ?? null,
          decisionLocationName: row.decision_location_name ?? null,
          decidedAt: row.decided_at ?? null,
          blackouts: toBlackouts(row.blackouts),
        };
      }
    }
    return map;
  } catch {
    return null;
  }
}

/**
 * "Submitted at Sewell" when the request came from a different store than the one being viewed.
 * Name order: server answer, then the viewer's own store list, then a generic label.
 */
export function submittedAtLabel(
  requestLocationId: string | null | undefined,
  currentLocationId: string | null | undefined,
  names: { serverName?: string | null; myLocations?: { id: string; name: string }[] } = {},
): string | null {
  if (!requestLocationId || !currentLocationId || requestLocationId === currentLocationId) return null;
  const name = names.serverName || names.myLocations?.find((l) => l.id === requestLocationId)?.name || null;
  return name ? "Submitted at " + name : "Submitted at another store";
}

/** user_ids assigned to a store (user_locations). Empty on any error. */
export async function fetchStoreUserIds(locationId: string): Promise<string[]> {
  try {
    const { data, error } = await supabase.from("user_locations").select("user_id").eq("location_id", locationId);
    if (error || !data) return [];
    return Array.from(new Set((data as { user_id: string }[]).map((r) => r.user_id).filter(Boolean)));
  } catch {
    return [];
  }
}

/** Splits a list for .in() filters so the request URL stays short. */
export function chunk<T>(list: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Adds rows whose id isn't already in the list (own-store rows win). */
export function mergeById<T extends { id: string }>(own: T[], extra: T[]): T[] {
  const seen = new Set(own.map((r) => r.id));
  const merged = [...own];
  for (const r of extra) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      merged.push(r);
    }
  }
  return merged;
}

/**
 * Withdraw a time-off request. 0163 lets a manager at ANY of the requester's stores (same org) withdraw and
 * records the store acted from. Before 0163 is applied the 2-argument call doesn't exist, so this retries
 * the original 1-argument call (submitted store's managers only, as today). Throws the database error.
 */
export async function withdrawTimeOffRequest(requestId: string, decisionLocationId?: string | null): Promise<void> {
  const rpc = supabase.rpc as any;
  const { error } = await rpc("withdraw_availability_request", {
    _request_id: requestId,
    _decision_location_id: decisionLocationId ?? null,
  });
  if (!error) return;
  if (!isMissingDbFunction(error)) throw error;
  const { error: legacyError } = await rpc("withdraw_availability_request", { _request_id: requestId });
  if (legacyError) throw legacyError;
}

/** "Approved at Sewell by Desiree Martinez" from the decision audit (0162/0163); null when unknown. */
export function decisionLabel(info: TimeOffStoreInfo | null | undefined, currentStatus?: string | null): string | null {
  if (!info?.decidedAction) return null;
  if (currentStatus && currentStatus !== info.decidedAction) return null;
  if (!info.decisionLocationName && !info.decidedByName) return null;
  const verb = info.decidedAction === "approved" ? "Approved" : "Denied";
  return verb + (info.decisionLocationName ? " at " + info.decisionLocationName : "") + (info.decidedByName ? " by " + info.decidedByName : "");
}
