/**
 * Temporary availability blocks ("Spring Break", "Summer Break", ...).
 *
 * Stored in public.temporary_availability_blocks (drizzle 0138). One block = a named stretch of full
 * calendar dates (YYYY-MM-DD, year always included) when the person is UNAVAILABLE, the same meaning
 * as approved multi-day time off. Blocks for one person never overlap; end is on or after start.
 * The database trigger is the source of truth for those rules; validateTemporaryBlock mirrors it so
 * the form can explain the problem before saving.
 *
 * Per-weekday windows (drizzle 0139, column weekly_windows): optional, same shape and same meaning as
 * weekly availability (profiles.weekly_availability, see @/types/availability): per weekday either
 * "can't work all day" (available: false) or a list of CAN'T-work time windows. They are scoped to the
 * block's date range. NULL (or windows that restrict nothing) = full days, every day in the range,
 * which is what every block saved before 0139 is. Two blocks of one person may overlap in dates only
 * when their windows do not intersect on a weekday inside the shared dates; a full-day block conflicts
 * with anything its dates overlap.
 *
 * On the schedule, blocks are shown through the existing time-off path: toScheduleAvailabilityRequest
 * turns a block into the same shape as an availability_requests row (multi_day, approved), so the
 * same chips, popovers and conflict warnings apply. Only the label differs ("Availability").
 */
import { DateTime } from "luxon";
import {
  DAY_KEYS,
  dayHasRestriction,
  normalizeTime,
  sanitizeBlocks,
  timeToMinutes,
  type DayKey,
  type WeeklyAvailability,
} from "@/types/availability";
import { validateWeeklyBlocks } from "@/lib/weeklyAvailabilityEditing";

export interface TemporaryAvailabilityBlock {
  id: string;
  user_id: string;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  /** Optional per-weekday can't-work windows. NULL/undefined = full days. */
  weekly_windows?: WeeklyAvailability | null;
  created_at?: string;
  updated_at?: string;
}

export interface TemporaryBlockDraft {
  id?: string;
  name: string;
  start_date: string;
  end_date: string;
  /** Optional per-weekday can't-work windows. null/undefined = full days (the default). */
  weekly_windows?: WeeklyAvailability | null;
}

/** request_type used for blocks once they are merged into the schedule's availability requests. */
export const TEMP_AVAILABILITY_REQUEST_TYPE = "temporary_availability";
export const TEMP_BLOCK_NAME_MAX = 60;
/** Postgres error code the 0138 trigger raises for overlapping blocks. */
export const TEMP_BLOCK_OVERLAP_CODE = "23P01";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True only for a real calendar date written as YYYY-MM-DD with a plausible year (2000-2099). */
export function isFullIsoDate(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  if (year < 2000 || year > 2099) return false;
  return DateTime.fromISO(value).isValid;
}

/**
 * Windows as stored: all 7 weekdays cleaned, or null when they restrict nothing (= full days).
 * Mirrors _temporary_availability_normalize_windows in the database.
 */
export function normalizeBlockWindows(windows: WeeklyAvailability | null | undefined): WeeklyAvailability | null {
  if (!windows || typeof windows !== "object") return null;
  const out: WeeklyAvailability = {};
  let restricted = false;
  for (const key of DAY_KEYS) {
    const d = windows[key];
    if (d && d.available === false) {
      out[key] = { available: false, blocks: [] };
    } else {
      out[key] = { available: true, blocks: sanitizeBlocks(d?.blocks) };
    }
    if (dayHasRestriction(out[key])) restricted = true;
  }
  return restricted ? out : null;
}

export const MINUTES_PER_DAY = 24 * 60;

/** Weekday key (monday..sunday) of a YYYY-MM-DD date. */
export function weekdayKeyOf(date: string): DayKey {
  return DAY_KEYS[DateTime.fromISO(date).weekday - 1];
}

/**
 * Minute ranges [start, end) a block blocks on one weekday. Full-day blocks (no windows) and days
 * switched off block 0..1440; a day with no restriction blocks nothing.
 */
export function blockedMinuteRanges(windows: WeeklyAvailability | null | undefined, day: DayKey): Array<[number, number]> {
  const w = normalizeBlockWindows(windows);
  if (!w) return [[0, MINUTES_PER_DAY]];
  const d = w[day];
  if (!d) return [];
  if (d.available === false) return [[0, MINUTES_PER_DAY]];
  return sanitizeBlocks(d.blocks).map((b) => [timeToMinutes(b.start), timeToMinutes(b.end)] as [number, number]);
}

/** Inclusive date ranges overlap when each starts on or before the other ends. */
export function dateRangesOverlap(
  a: Pick<TemporaryBlockDraft, "start_date" | "end_date">,
  b: Pick<TemporaryBlockDraft, "start_date" | "end_date">
): boolean {
  return a.start_date <= b.end_date && b.start_date <= a.end_date;
}

/** Weekdays that occur in the dates two blocks share (at most 7, empty when the dates don't overlap). */
function sharedWeekdays(
  a: Pick<TemporaryBlockDraft, "start_date" | "end_date">,
  b: Pick<TemporaryBlockDraft, "start_date" | "end_date">
): DayKey[] {
  const from = a.start_date > b.start_date ? a.start_date : b.start_date;
  const to = a.end_date < b.end_date ? a.end_date : b.end_date;
  if (from > to) return [];
  const days = new Set<DayKey>();
  let cursor = DateTime.fromISO(from);
  for (let i = 0; i < 7 && cursor.toISODate()! <= to; i++) {
    days.add(DAY_KEYS[cursor.weekday - 1]);
    cursor = cursor.plus({ days: 1 });
  }
  return [...days];
}

type BlockLike = Pick<TemporaryBlockDraft, "start_date" | "end_date" | "weekly_windows">;

/**
 * Two blocks of the same person clash when their dates overlap AND they can't both stand: a full-day
 * block (no windows) clashes with anything its dates overlap; two blocks with windows clash only when
 * some weekday inside the shared dates has intersecting windows. Back-to-back windows (end = next
 * start) don't intersect. Mirrors _temporary_availability_blocks_guard in the database.
 */
export function blocksOverlap(a: BlockLike, b: BlockLike): boolean {
  if (!dateRangesOverlap(a, b)) return false;
  const wa = normalizeBlockWindows(a.weekly_windows);
  const wb = normalizeBlockWindows(b.weekly_windows);
  if (!wa || !wb) return true;
  return sharedWeekdays(a, b).some((day) =>
    blockedMinuteRanges(wa, day).some(([s1, e1]) => blockedMinuteRanges(wb, day).some(([s2, e2]) => s1 < e2 && s2 < e1))
  );
}

/** First problem with a draft, or null when it can be saved. `existing` = the person's saved blocks. */
export function validateTemporaryBlock(
  draft: TemporaryBlockDraft,
  existing: Pick<TemporaryAvailabilityBlock, "id" | "name" | "start_date" | "end_date" | "weekly_windows">[]
): string | null {
  const name = draft.name.trim();
  if (!name) return "Give the block a name, like Spring Break";
  if (name.length > TEMP_BLOCK_NAME_MAX) return `Keep the name under ${TEMP_BLOCK_NAME_MAX + 1} characters`;
  if (!isFullIsoDate(draft.start_date)) return "Pick a full start date (month, day and year)";
  if (!isFullIsoDate(draft.end_date)) return "Pick a full end date (month, day and year)";
  if (draft.end_date < draft.start_date) return "End date must be on or after the start date";
  if (draft.weekly_windows) {
    const windowProblem = validateWeeklyBlocks(draft.weekly_windows);
    if (windowProblem) return windowProblem;
    if (!normalizeBlockWindows(draft.weekly_windows)) {
      return "Pick at least one day or time they can't work, or turn off \"Only certain days or hours\"";
    }
  }
  const clash = existing.find((b) => b.id !== draft.id && blocksOverlap(draft, b));
  if (clash) return `Overlaps ${clash.name} (${formatBlockRange(clash.start_date, clash.end_date)})`;
  return null;
}

/** "Mon 8:00 AM – 12:00 PM · Tue all day" style summary of a block's windows, or null for full days. */
export function formatBlockWindows(windows: WeeklyAvailability | null | undefined): string | null {
  const w = normalizeBlockWindows(windows);
  if (!w) return null;
  const labels: Record<DayKey, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };
  const fmt = (t: string) => {
    const [h, m] = normalizeTime(t).split(":").map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h >= 12 ? "PM" : "AM"}`;
  };
  return DAY_KEYS.filter((k) => dayHasRestriction(w[k]))
    .map((k) => {
      const d = w[k]!;
      return d.available === false ? `${labels[k]} all day` : `${labels[k]} ${sanitizeBlocks(d.blocks).map((b) => `${fmt(b.start)}–${fmt(b.end)}`).join(", ")}`;
    })
    .join(" · ");
}

/** "Mar 15, 2027 – Mar 19, 2027" (always with the year), or one date for a one-day block. */
export function formatBlockRange(start: string, end: string): string {
  const fmt = (d: string) => DateTime.fromISO(d).toFormat("MMM d, yyyy");
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

export type BlockTiming = "active" | "upcoming" | "past";

export function blockTiming(block: Pick<TemporaryBlockDraft, "start_date" | "end_date">, today: string): BlockTiming {
  if (block.end_date < today) return "past";
  if (block.start_date > today) return "upcoming";
  return "active";
}

/** Badge count on the Temporary availability tab: blocks that are happening now or still ahead. */
export function countActiveAndUpcoming(blocks: Pick<TemporaryBlockDraft, "start_date" | "end_date">[], today: string): number {
  return blocks.filter((b) => blockTiming(b, today) !== "past").length;
}

export function sortBlocks<T extends Pick<TemporaryBlockDraft, "start_date" | "end_date">>(blocks: T[]): T[] {
  return [...blocks].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date));
}

/** Schedule-facing shape: same fields the schedule reads from availability_requests rows. */
export interface ScheduleTemporaryAvailabilityRequest {
  id: string;
  user_id: string;
  request_type: typeof TEMP_AVAILABILITY_REQUEST_TYPE;
  /** multi_day = whole block as full days; full_day / partial_day = one date of a block with windows. */
  time_scope: "multi_day" | "full_day" | "partial_day";
  status: "approved";
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  notes: string;
  block_name: string;
}

export function toScheduleAvailabilityRequest(block: TemporaryAvailabilityBlock): ScheduleTemporaryAvailabilityRequest {
  return {
    id: `temp-availability-${block.id}`,
    user_id: block.user_id,
    request_type: TEMP_AVAILABILITY_REQUEST_TYPE,
    time_scope: "multi_day",
    status: "approved",
    start_date: block.start_date,
    end_date: block.end_date,
    start_time: null,
    end_time: null,
    notes: block.name,
    block_name: block.name,
  };
}

/** "HH:MM" -> "HH:MM:00", the same text shape shift/time-off times have, so string comparisons line up. */
const withSeconds = (t: string) => `${normalizeTime(t)}:00`;

/**
 * What the schedule needs for one block between rangeStart and rangeEnd (inclusive YYYY-MM-DD).
 * Full-day blocks stay ONE multi_day request (unchanged from before windows existed). Blocks with
 * windows become one request per date: full_day when that weekday is switched off, one partial_day
 * request per can't-work window otherwise, and nothing on weekdays the block doesn't restrict. They
 * use the same shapes as time off, so the hatch, hours label, popover and conflict warnings all apply.
 */
export function expandBlockForSchedule(
  block: TemporaryAvailabilityBlock,
  rangeStart: string,
  rangeEnd: string
): ScheduleTemporaryAvailabilityRequest[] {
  const windows = normalizeBlockWindows(block.weekly_windows);
  if (!windows) return [toScheduleAvailabilityRequest(block)];
  const from = block.start_date > rangeStart ? block.start_date : rangeStart;
  const to = block.end_date < rangeEnd ? block.end_date : rangeEnd;
  const out: ScheduleTemporaryAvailabilityRequest[] = [];
  for (let cursor = DateTime.fromISO(from); cursor.isValid && cursor.toISODate()! <= to; cursor = cursor.plus({ days: 1 })) {
    const date = cursor.toISODate()!;
    const day = windows[DAY_KEYS[cursor.weekday - 1]];
    if (!day || !dayHasRestriction(day)) continue;
    const base = {
      user_id: block.user_id,
      request_type: TEMP_AVAILABILITY_REQUEST_TYPE as typeof TEMP_AVAILABILITY_REQUEST_TYPE,
      status: "approved" as const,
      start_date: date,
      end_date: date,
      notes: block.name,
      block_name: block.name,
    };
    if (day.available === false) {
      out.push({ ...base, id: `temp-availability-${block.id}-${date}`, time_scope: "full_day", start_time: null, end_time: null });
      continue;
    }
    sanitizeBlocks(day.blocks).forEach((w, i) =>
      out.push({ ...base, id: `temp-availability-${block.id}-${date}-${i}`, time_scope: "partial_day", start_time: withSeconds(w.start), end_time: withSeconds(w.end) })
    );
  }
  return out;
}

/**
 * Does a shift (HH:MM[:SS] strings) intersect this request? Only partial_day temporary-availability
 * requests are time-aware here; every other request keeps the existing "any shift that day conflicts".
 */
export function shiftIntersectsTemporaryWindow(
  request: { request_type?: string | null; time_scope?: string | null; start_time?: string | null; end_time?: string | null },
  shift: { start_time?: string | null; end_time?: string | null } | null | undefined
): boolean {
  if (!isTemporaryAvailabilityRequest(request) || request.time_scope !== "partial_day") return true;
  if (!request.start_time || !request.end_time || !shift?.start_time || !shift?.end_time) return true;
  return timeToMinutes(shift.start_time) < timeToMinutes(request.end_time) && timeToMinutes(shift.end_time) > timeToMinutes(request.start_time);
}

export function isTemporaryAvailabilityRequest(request: { request_type?: string | null } | null | undefined): boolean {
  return request?.request_type === TEMP_AVAILABILITY_REQUEST_TYPE;
}

/** Cell label for an unavailable stretch on the schedule: "Availability" for blocks, "Time Off" otherwise. */
export function scheduleBlockedLabel(request: { request_type?: string | null } | null | undefined): string {
  return isTemporaryAvailabilityRequest(request) ? "Availability" : "Time Off";
}

/** Friendly text for a save error from Supabase (overlap trigger, check constraints, RLS). */
export function temporaryBlockSaveError(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Couldn't save the block";
  if (error.code === TEMP_BLOCK_OVERLAP_CODE) return error.message || "These dates overlap another block";
  if (error.code === "23514") return "Check the name and dates (full dates, end on or after start)";
  if (error.code === "42501") return "You don't have permission to change this person's availability";
  // .single() after an update/delete that matched no row: already gone, or not allowed (RLS).
  if (error.code === "PGRST116") return "That block was already removed or you can't change it";
  return "Couldn't save the block";
}
