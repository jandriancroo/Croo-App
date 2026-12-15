// RC-166 paid time off eligibility — client side (Ryan, Dec 15 2026).
// Rule (Jordan, Dec 15): a paid time-off date is eligible at a store when the person had any published shift
// at that store in the same pay period (that store's own pay period settings). The DATABASE decides
// (0164 paid_time_off_eligible_dates; 0165 checks again on save). This file only asks and shapes the answer.
// Fails soft: when 0164 isn't applied (or the call fails) fetchPaidTimeOffEligibility returns null and the
// request form keeps its previous behavior (the store being viewed, any past/present date).

import { supabase } from "@/integrations/supabase/client";
import { requestDays } from "@/lib/timeOffBlackouts";

export const PAID_TIME_OFF_TYPES = ["paid", "vacation", "sick"] as const;
export const isPaidTimeOffType = (t: string | null | undefined) => !!t && (PAID_TIME_OFF_TYPES as readonly string[]).includes(t);

export interface EligibleStore {
  locationId: string;
  locationName: string;
  /** yyyy-MM-dd */
  dates: Set<string>;
}

/** Same calendar arithmetic as payPeriods.ts (no DST drift). */
export function addDaysIso(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const r = new Date(Date.UTC(y, m - 1, day + n));
  return r.toISOString().slice(0, 10);
}

/** How far back the paid form looks (paid requests are past/present only). */
export const PAID_LOOKBACK_DAYS = 366;

export async function fetchPaidTimeOffEligibility(userId: string, from: string, to: string): Promise<EligibleStore[] | null> {
  if (!userId || !from || !to) return null;
  try {
    const { data, error } = await (supabase.rpc as any)("paid_time_off_eligible_dates", { _user_id: userId, _from: from, _to: to });
    if (error || !Array.isArray(data)) return null;
    const byStore = new Map<string, EligibleStore>();
    for (const row of data as any[]) {
      if (!row?.location_id || !row?.eligible_date) continue;
      const id = String(row.location_id);
      let s = byStore.get(id);
      if (!s) {
        s = { locationId: id, locationName: String(row.location_name ?? "Store"), dates: new Set() };
        byStore.set(id, s);
      }
      s.dates.add(String(row.eligible_date).slice(0, 10));
    }
    return Array.from(byStore.values()).sort((a, b) => a.locationName.localeCompare(b.locationName));
  } catch {
    return null;
  }
}

/** Every requested day (start..end inclusive). */
export function paidRequestDays(start: string, end?: string | null): string[] {
  return start ? requestDays(start, end) : [];
}

/** Stores where EVERY requested day is eligible. */
export function storesEligibleForAll(stores: EligibleStore[], days: string[]): EligibleStore[] {
  if (days.length === 0) return [];
  return stores.filter((s) => days.every((d) => s.dates.has(d)));
}

/** Requested days that are NOT eligible at this store. */
export function ineligibleDays(store: EligibleStore | null | undefined, days: string[]): string[] {
  if (!store) return days;
  return days.filter((d) => !store.dates.has(d));
}

/** Can this calendar day be picked for paid time off at the chosen store? (past/present only, eligible) */
export function isPaidDateSelectable(day: string, store: EligibleStore | null | undefined, today: string): boolean {
  return !!store && day <= today && store.dates.has(day);
}

/** The 0165 save check's message (store + dates), or null for any other error. */
export function paidEligibilityErrorMessage(error: unknown): string | null {
  const e = error as { code?: string; message?: string } | null;
  if (!e || typeof e.message !== "string") return null;
  if (e.code === "23514" || /Not eligible for paid time off|must be tied to a store|override paid time off eligibility/i.test(e.message)) {
    return e.message;
  }
  return null;
}

export const paidConfirmText = (storeName: string) =>
  "You're requesting paid time off from " + storeName + ". Approve submitting this request to this location?";
