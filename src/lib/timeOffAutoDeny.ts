// Blackout-date time-off auto-deny (Jordan, Dec 16 2026).
// Today the Request Time Off form only WARNS when a requested day is a blackout date for the store the
// request goes to, and still submits it as pending. New rule: such a request is saved as denied, with a
// denial_reason that starts with AUTO_DENIED_PREFIX so it reads as automatic, not a manager's denial.
// Multi-day: auto-denied when ANY requested day is a blackout day (same test the existing warning uses).
// Dates are plain 'YYYY-MM-DD' calendar days, compared as strings (no new Date('YYYY-MM-DD')).

import { formatDateOnly, parseDateOnly } from "@/utils/timezoneUtils";

/** Same prefix the existing past-cutoff auto-deny writes (RequestAvailabilityDialog). */
export const AUTO_DENIED_PREFIX = "Auto-denied:";

const isIsoDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Every 'YYYY-MM-DD' day from start to end (inclusive), order-independent; just start when end is missing. */
export function requestedCalendarDays(start: string, end?: string | null): string[] {
  if (!isIsoDay(start)) return [];
  const last = isIsoDay(end) ? end : start;
  const [a, b] = start <= last ? [start, last] : [last, start];
  const days: string[] = [];
  const cur = parseDateOnly(a);
  const stop = parseDateOnly(b);
  while (cur <= stop && days.length < 400) {
    days.push(formatDateOnly(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return days;
}

/** Blackout days (sorted, unique) that fall inside the request. */
export function blackoutDaysInRequest(
  blackoutDates: readonly string[] | null | undefined,
  start: string,
  end?: string | null,
): string[] {
  if (!blackoutDates || blackoutDates.length === 0) return [];
  const days = new Set(requestedCalendarDays(start, end));
  return Array.from(new Set(blackoutDates.map((d) => String(d).slice(0, 10)).filter((d) => days.has(d)))).sort();
}

const shortDay = (d: string) => parseDateOnly(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** denial_reason saved on a blackout auto-deny. */
export function blackoutAutoDenyReason(days: string[]): string {
  const list = days.map(shortDay).join(", ");
  return `${AUTO_DENIED_PREFIX} ${days.length === 1 ? "blackout date" : "blackout dates"} (${list}). Time off isn't available on blackout dates.`;
}

/** True for a denied request the app denied automatically (blackout or past cutoff), not a manager. */
export function isAutoDeniedRequest(r: { status?: string | null; denial_reason?: string | null } | null | undefined): boolean {
  return !!r && r.status === "denied" && typeof r.denial_reason === "string" && r.denial_reason.startsWith(AUTO_DENIED_PREFIX);
}
