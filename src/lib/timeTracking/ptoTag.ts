// RC-166 item 6 (Jordan, Dec 15 2026): the gray "PTO" tag on Time Tracking day rows shows ONLY at the store an
// APPROVED PAID request is tied to (availability_requests.location_id), only on that request's days.
// Unpaid time off never shows a PTO tag. Display only: paid hours still come from payroll_hours / fetchPtoData.
// Before: any is_time_off shift on that date, at every store the person is on, paid or unpaid.

import { requestDays } from "@/lib/timeOffBlackouts";
import { isPaidTimeOffType, PAID_TIME_OFF_TYPES } from "@/lib/paidTimeOffEligibility";

export { PAID_TIME_OFF_TYPES };

export interface PtoTagRequest {
  user_id: string;
  location_id: string | null;
  status: string | null;
  request_type: string | null;
  start_date: string;
  end_date: string | null;
}

/** user_id -> yyyy-MM-dd days in [periodStart, periodEnd] that get the PTO tag at this store. */
export function buildPtoTagDates(
  requests: PtoTagRequest[] | null | undefined,
  locationId: string | null | undefined,
  periodStart: string,
  periodEnd: string,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!locationId) return out;
  for (const r of requests || []) {
    if (!r || r.status !== "approved" || !isPaidTimeOffType(r.request_type) || r.location_id !== locationId || !r.start_date) continue;
    for (const d of requestDays(r.start_date, r.end_date)) {
      if (d < periodStart || d > periodEnd) continue;
      let s = out.get(r.user_id);
      if (!s) out.set(r.user_id, (s = new Set()));
      s.add(d);
    }
  }
  return out;
}

export function showPtoTag(card: { ptoTagDates?: Set<string> | null } | null | undefined, day: string): boolean {
  return !!card?.ptoTagDates?.has(day);
}
