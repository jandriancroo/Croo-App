/**
 * Schedule "min/max weekly hours" helpers.
 *
 * Source of truth for a person's min/max is profiles.min_weekly_hours /
 * profiles.max_weekly_hours — the same columns the Availability page's
 * "Scheduling Preferences" section reads and writes.
 */

export type HoursStatus = 'green' | 'red' | 'amber' | 'none';

const toNum = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export function normalizeHours(v: number | string | null | undefined): number | null {
  return toNum(v);
}

/** True when neither a min nor a max weekly hours value is set. */
export function hasNoMinMax(min: number | string | null | undefined, max: number | string | null | undefined): boolean {
  return toNum(min) === null && toNum(max) === null;
}

/**
 * green  = inside min..max (inclusive)
 * red    = over max
 * amber  = under min
 * none   = no min and no max set (gray)
 * When only one bound is set, only that bound is checked.
 */
export function hoursStatus(
  scheduled: number,
  min: number | string | null | undefined,
  max: number | string | null | undefined,
): HoursStatus {
  const lo = toNum(min);
  const hi = toNum(max);
  if (lo === null && hi === null) return 'none';
  if (hi !== null && scheduled > hi) return 'red';
  if (lo !== null && scheduled < lo) return 'amber';
  return 'green';
}

export const HOURS_STATUS_LABEL: Record<HoursStatus, string> = {
  green: 'Within range',
  red: 'Over max',
  amber: 'Under min',
  none: 'No min/max set',
};

const fmt = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** Short note under the range bar. */
export function hoursNote(
  scheduled: number,
  min: number | string | null | undefined,
  max: number | string | null | undefined,
): string {
  const lo = toNum(min);
  const hi = toNum(max);
  const status = hoursStatus(scheduled, lo, hi);
  if (status === 'none') return '';
  if (status === 'red' && hi !== null) return `${fmt(scheduled - hi)} hrs over max`;
  if (status === 'amber' && lo !== null) return `${fmt(lo - scheduled)} hrs under min`;
  const parts: string[] = [];
  if (lo !== null) parts.push(`${fmt(scheduled - lo)} hrs above min`);
  if (hi !== null) parts.push(`${fmt(hi - scheduled)} hrs under max`);
  return parts.join(' · ');
}

export interface RangeBarGeometry {
  /** Right end of the bar, in hours. */
  scale: number;
  scheduledPct: number;
  minPct: number | null;
  maxPct: number | null;
}

/** Positions (0-100%) for the range bar: track, min..max zone, scheduled fill + marker. */
export function rangeBarGeometry(
  scheduled: number,
  min: number | string | null | undefined,
  max: number | string | null | undefined,
): RangeBarGeometry {
  const lo = toNum(min);
  const hi = toNum(max);
  const top = Math.max(scheduled, lo ?? 0, hi ?? 0, 1);
  const scale = top * 1.15;
  const pct = (v: number) => Math.max(0, Math.min(100, (v / scale) * 100));
  return {
    scale,
    scheduledPct: pct(Math.max(0, scheduled)),
    minPct: lo === null ? null : pct(lo),
    maxPct: hi === null ? null : pct(hi),
  };
}

/** Route of the Availability page, which holds the "Scheduling Preferences" section (manager only). */
export const AVAILABILITY_PREFERENCES_ROUTE = '/availability';

/** Text color for the scheduled-hours figure, matching the Dec 8 mockup. */
export const HOURS_STATUS_TEXT_CLASS: Record<HoursStatus, string> = {
  green: "text-[#1d9047]",
  red: "text-[#f42525]",
  amber: "text-[#ce8509]",
  none: "text-muted-foreground",
};
