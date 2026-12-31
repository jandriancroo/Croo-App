// Pure calendar-date math on yyyy-MM-dd strings (no time, no timezone conversion).
// Shared rule:
// - Today or a past viewed day: average that weekday's 4 most recent FULLY CLOSED
//   days (strictly before store-local today and before the viewed day). Today
//   (partial) never counts.
// - Future viewed day (Jordan, Dec 16 / 25 / 26): the 4 preceding same-weekdays
//   counting back from the viewed day. Finished days use actual sales; today or a
//   still-future day uses that day's saved projection as a stand-in.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtc(date: string): Date {
  if (!DATE_RE.test(date)) throw new Error(`Invalid calendar date: ${date}`);
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`Invalid calendar date: ${date}`);
  }
  return dt;
}

function fromUtc(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addCalendarDays(date: string, days: number): string {
  const dt = toUtc(date);
  dt.setUTCDate(dt.getUTCDate() + days);
  return fromUtc(dt);
}

/** 0 = Sunday ... 6 = Saturday, for a plain calendar date. */
export function calendarWeekday(date: string): number {
  return toUtc(date).getUTCDay();
}

/**
 * Latest same-weekday date strictly before the viewed day.
 * Today and past viewed days also stay strictly before store-local today, so
 * today's partial sales never enter the history. A future viewed day counts
 * back from that viewed day, so today and intervening future same-weekdays
 * can appear as Goal stand-ins.
 */
function sameWeekdayHistoryAnchor(viewedDate: string, today: string): string {
  toUtc(viewedDate);
  toUtc(today);
  const limit = viewedDate > today ? viewedDate : (viewedDate < today ? viewedDate : today);
  const viewedDow = calendarWeekday(viewedDate);
  let anchor = addCalendarDays(limit, -1);
  while (calendarWeekday(anchor) !== viewedDow) anchor = addCalendarDays(anchor, -1);
  return anchor;
}

/**
 * The 4 most recent open same-weekday dates for `viewedDate`, newest first.
 *
 * Store closures (Jordan, Dec 25 2026): pass `isClosed`; a marked closed
 * same-weekday is skipped entirely (it neither counts as $0 nor takes one of the
 * slots), and the walk steps back another week to find up to `count` OPEN
 * same-weekdays. Without `isClosed` the result is unchanged.
 * The walk stops after MAX_LOOKBACK_WEEKS so an always-closed store can't loop.
 */
export const MAX_LOOKBACK_WEEKS = 52;
export function finishedSameWeekdayHistory(
  viewedDate: string,
  today: string,
  count = 4,
  isClosed?: (date: string) => boolean,
): string[] {
  const anchor = sameWeekdayHistoryAnchor(viewedDate, today);
  if (!isClosed) return Array.from({ length: count }, (_, i) => addCalendarDays(anchor, -7 * i));
  const out: string[] = [];
  for (let i = 0; i < MAX_LOOKBACK_WEEKS && out.length < count; i++) {
    const date = addCalendarDays(anchor, -7 * i);
    if (!isClosed(date)) out.push(date);
  }
  return out;
}

export interface SameWeekdayHistoryDisplayRow {
  date: string;
  closed: boolean;
}

/**
 * Popup list for the same walk as `finishedSameWeekdayHistory` (Jordan, Dec 26 2026).
 * Marked closed same-weekdays stay in date order so the history can show them;
 * they are not part of the average. Open dates match `finishedSameWeekdayHistory`.
 */
export function finishedSameWeekdayHistoryDisplay(
  viewedDate: string,
  today: string,
  count = 4,
  isClosed?: (date: string) => boolean,
): SameWeekdayHistoryDisplayRow[] {
  const anchor = sameWeekdayHistoryAnchor(viewedDate, today);
  if (!isClosed) {
    return Array.from({ length: count }, (_, i) => ({
      date: addCalendarDays(anchor, -7 * i),
      closed: false,
    }));
  }
  const out: SameWeekdayHistoryDisplayRow[] = [];
  let openCount = 0;
  for (let i = 0; i < MAX_LOOKBACK_WEEKS && openCount < count; i++) {
    const date = addCalendarDays(anchor, -7 * i);
    const closed = isClosed(date);
    out.push({ date, closed });
    if (!closed) openCount++;
  }
  return out;
}
