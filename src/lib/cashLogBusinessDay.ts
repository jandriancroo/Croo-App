import { getBusinessDateForTimestamp, getDateInTimezone } from '@/utils/timezoneUtils';

/** Local hour (store tz) at which a same-business-day safe count switches from AM to PM. */
export const SAFE_COUNT_PM_START_HOUR = 15;

export type SafeCountShift = 'AM' | 'PM';

/**
 * Business date + suggested safe-count slot for a timestamp.
 * After midnight but before the overnight cutoff the count belongs to the prior
 * business day's close, so it is PM. Otherwise AM before 15:00, PM from 15:00.
 */
export function getSafeCountShiftForTimestamp(
  ts: string | Date,
  timezone: string,
  closeTime?: string | null,
): { businessDate: string; shift: SafeCountShift } {
  const date = typeof ts === 'string' ? new Date(ts) : ts;
  const businessDate = getBusinessDateForTimestamp(date, timezone, closeTime);
  const calendarDate = getDateInTimezone(date, timezone);
  if (businessDate < calendarDate) return { businessDate, shift: 'PM' };
  const hour = parseInt(
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', hour12: false }).format(date),
    10,
  ) % 24;
  return { businessDate, shift: hour < SAFE_COUNT_PM_START_HOUR ? 'AM' : 'PM' };
}

/** Suggested slot if still open, else the other open slot, else the suggestion. */
export function pickSafeCountShift(suggested: SafeCountShift, existing: SafeCountShift[]): SafeCountShift {
  if (!existing.includes(suggested)) return suggested;
  const other: SafeCountShift = suggested === 'AM' ? 'PM' : 'AM';
  return existing.includes(other) ? suggested : other;
}
