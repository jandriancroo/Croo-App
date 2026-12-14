// Punch clock settings page helpers (v4 merged theme list).
//
// Pure functions only: how a theme row's timing reads, the "Scheduled — Jan 5" label, and the
// schedule window math. The tablet-side rules (scheduled = temporary takeover, saved default comes
// back on its own) live in src/lib/punchClockTheme.ts and are NOT duplicated here.
//
// Admin settings only: nothing here reads or writes punches, PINs, clock rules or breaks.
import { format, addDays, addHours } from "date-fns";
import { dateTimeInTimezone } from "@/lib/punchClockTheme";
import { toISOStringInTimezone } from "@/utils/timezoneUtils";

export type ThemeTiming = "always" | "scheduled";
export type ScheduleDuration = "24h" | "3d" | "5d" | "custom";

export interface ThemeWindow {
  start_at: string | null;
  end_at: string | null;
}

/** Built-in theme keys an old settings row may hold instead of a row id, mapped to the seeded row name. */
export const BUILTIN_KEY_TO_NAME: Record<string, string> = {
  nature_facts: "Nature & Random Facts",
  historical_quotes: "Historical & Wise Quotes",
};

/**
 * "Always" = no window. Legacy rows may still carry the old 2000-2099 sentinel window, so those
 * read as "always" too (same rule the page used before v4).
 */
export function themeTiming(t: ThemeWindow): ThemeTiming {
  if (!t.start_at || !t.end_at) return "always";
  const s = new Date(t.start_at);
  const e = new Date(t.end_at);
  if (s.getUTCFullYear() <= 2001 && e.getUTCFullYear() >= 2098) return "always";
  return "scheduled";
}

/** 'yyyy-MM-dd' -> "Jan 5" without any time zone shift (the date is already the store's date). */
export function shortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return "";
  return format(new Date(y, m - 1, d), "MMM d");
}

/** The row's details line: "Always Active" or "Scheduled — Jan 5" (start date in the store's time zone). */
export function themeDetailsLabel(t: ThemeWindow, timezone: string): string {
  if (themeTiming(t) === "always") return "Always Active";
  return `Scheduled — ${shortDate(dateTimeInTimezone(t.start_at!, timezone).date)}`;
}

/** End date/time for a quick duration, from the start the admin picked (store wall clock in, wall clock out). */
export function endFromDuration(startDate: string, startTime: string, duration: ScheduleDuration): { date: string; time: string } | null {
  if (duration === "custom" || !startDate) return null;
  const start = new Date(`${startDate}T${startTime || "00:00"}`);
  if (Number.isNaN(start.getTime())) return null;
  const end = duration === "24h" ? addHours(start, 24) : duration === "3d" ? addDays(start, 3) : addDays(start, 5);
  return { date: format(end, "yyyy-MM-dd"), time: format(end, "HH:mm") };
}

export interface ScheduleDraft {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

/** Validate a schedule draft and turn it into ISO instants in the store's time zone. */
export function buildScheduleWindow(d: ScheduleDraft, timezone: string): { ok: true; start_at: string; end_at: string } | { ok: false; error: string } {
  if (!d.startDate || !d.endDate) return { ok: false, error: "Please set start and end dates" };
  const start_at = toISOStringInTimezone(d.startDate, d.startTime || "00:00", timezone);
  const end_at = toISOStringInTimezone(d.endDate, d.endTime || "23:59", timezone);
  if (new Date(end_at) <= new Date(start_at)) return { ok: false, error: "End date must be after the start date" };
  return { ok: true, start_at, end_at };
}

/** A schedule draft from a saved theme (store wall clock), or empty defaults. */
export function draftFromTheme(t: ThemeWindow, timezone: string): ScheduleDraft {
  if (themeTiming(t) === "always") return { startDate: "", startTime: "00:00", endDate: "", endTime: "23:59" };
  const s = dateTimeInTimezone(t.start_at!, timezone);
  const e = dateTimeInTimezone(t.end_at!, timezone);
  return { startDate: s.date, startTime: s.time, endDate: e.date, endTime: e.time };
}

/** Which theme row is the store's current (saved) theme: by id, or a legacy built-in key by name. */
export function activeThemeId(savedValue: string | null | undefined, themes: { id: string; name: string }[]): string | null {
  if (!savedValue) return null;
  if (themes.some((t) => t.id === savedValue)) return savedValue;
  const name = BUILTIN_KEY_TO_NAME[savedValue];
  return name ? themes.find((t) => t.name === name)?.id ?? null : null;
}
