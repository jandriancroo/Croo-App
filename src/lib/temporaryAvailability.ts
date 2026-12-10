/**
 * Temporary availability blocks ("Spring Break", "Summer Break", ...).
 *
 * Stored in public.temporary_availability_blocks (drizzle 0138). One block = a named stretch of full
 * calendar dates (YYYY-MM-DD, year always included) when the person is UNAVAILABLE, the same meaning
 * as approved multi-day time off. Blocks for one person never overlap; end is on or after start.
 * The database trigger is the source of truth for those rules; validateTemporaryBlock mirrors it so
 * the form can explain the problem before saving.
 *
 * On the schedule, blocks are shown through the existing time-off path: toScheduleAvailabilityRequest
 * turns a block into the same shape as an availability_requests row (multi_day, approved), so the
 * same chips, popovers and conflict warnings apply. Only the label differs ("Availability").
 */
import { DateTime } from "luxon";

export interface TemporaryAvailabilityBlock {
  id: string;
  user_id: string;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  created_at?: string;
  updated_at?: string;
}

export interface TemporaryBlockDraft {
  id?: string;
  name: string;
  start_date: string;
  end_date: string;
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

/** Inclusive date ranges overlap when each starts on or before the other ends. */
export function blocksOverlap(
  a: Pick<TemporaryBlockDraft, "start_date" | "end_date">,
  b: Pick<TemporaryBlockDraft, "start_date" | "end_date">
): boolean {
  return a.start_date <= b.end_date && b.start_date <= a.end_date;
}

/** First problem with a draft, or null when it can be saved. `existing` = the person's saved blocks. */
export function validateTemporaryBlock(
  draft: TemporaryBlockDraft,
  existing: Pick<TemporaryAvailabilityBlock, "id" | "name" | "start_date" | "end_date">[]
): string | null {
  const name = draft.name.trim();
  if (!name) return "Give the block a name, like Spring Break";
  if (name.length > TEMP_BLOCK_NAME_MAX) return `Keep the name under ${TEMP_BLOCK_NAME_MAX + 1} characters`;
  if (!isFullIsoDate(draft.start_date)) return "Pick a full start date (month, day and year)";
  if (!isFullIsoDate(draft.end_date)) return "Pick a full end date (month, day and year)";
  if (draft.end_date < draft.start_date) return "End date must be on or after the start date";
  const clash = existing.find((b) => b.id !== draft.id && blocksOverlap(draft, b));
  if (clash) return `Overlaps ${clash.name} (${formatBlockRange(clash.start_date, clash.end_date)})`;
  return null;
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
  time_scope: "multi_day";
  status: "approved";
  start_date: string;
  end_date: string;
  start_time: null;
  end_time: null;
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
