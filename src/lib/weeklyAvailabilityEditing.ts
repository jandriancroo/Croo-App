import {
  DAY_KEYS,
  sanitizeBlocks,
  timeToMinutes,
  type DayAvailability,
  type DayKey,
  type WeeklyAvailability,
} from "@/types/availability";

/** Short weekday labels used by the weekly grid (and its error messages). */
export const DAY_LABELS: Record<DayKey, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

export const dayOf = (value: WeeklyAvailability, day: DayKey): DayAvailability =>
  value[day] ?? { available: true, blocks: [] };

/** First problem with a weekly grid (every window needs both times, end after start), or null. */
export function validateWeeklyBlocks(value: WeeklyAvailability): string | null {
  for (const day of DAY_KEYS) {
    const d = dayOf(value, day);
    if (!d.available) continue;
    for (const b of d.blocks ?? []) {
      if (!b.start || !b.end) return `${DAY_LABELS[day]}: fill in both times for each unavailable block`;
      if (timeToMinutes(b.end) <= timeToMinutes(b.start)) return `${DAY_LABELS[day]}: end time must be after start time`;
    }
  }
  return null;
}

/** The grid as it is stored: all 7 days, windows sanitized (empty/zero-length dropped, sorted). */
export function cleanWeeklyAvailability(value: WeeklyAvailability): WeeklyAvailability {
  const cleaned: WeeklyAvailability = {};
  for (const day of DAY_KEYS) {
    const d = dayOf(value, day);
    cleaned[day] = d.available
      ? { available: true, blocks: sanitizeBlocks(d.blocks) }
      : { available: false, blocks: [] };
  }
  return cleaned;
}
