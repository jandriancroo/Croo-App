/**
 * Store Closures (RC-110, migration 0143). Pure helpers, no I/O.
 *
 * Two kinds of full-day closures per store:
 *   - one-off dates (public.location_closures), with an optional short note ("Remodel")
 *   - repeating holidays the manager ticks (public.location_holiday_closures), dated per year by rule
 *
 * Kept identical to the SQL in drizzle/migrations/0143_store_closures.sql
 * (_store_holiday_date / _store_closure_label / _is_store_closed). The server functions are the
 * source of truth for the Salary build; this file only drives what screens show.
 *
 * Separate from location_settings.blackout_dates: blackout = no time off allowed; closure = store closed.
 * A closed day is only grayed on the schedule. Shifts and punches still work on it.
 */

export const HOLIDAY_KEYS = [
  'new_years_day',
  'easter_sunday',
  'memorial_day',
  'independence_day',
  'labor_day',
  'thanksgiving',
  'christmas_eve',
  'christmas_day',
] as const;

export type HolidayKey = (typeof HOLIDAY_KEYS)[number];

export const HOLIDAYS: Record<HolidayKey, { label: string; rule: string }> = {
  new_years_day: { label: "New Year's Day", rule: 'Jan 1' },
  easter_sunday: { label: 'Easter Sunday', rule: 'Computed each year' },
  memorial_day: { label: 'Memorial Day', rule: 'Last Monday of May' },
  independence_day: { label: 'Independence Day', rule: 'July 4' },
  labor_day: { label: 'Labor Day', rule: 'First Monday of September' },
  thanksgiving: { label: 'Thanksgiving Day', rule: '4th Thursday of November' },
  christmas_eve: { label: 'Christmas Eve', rule: 'Dec 24' },
  christmas_day: { label: 'Christmas Day', rule: 'Dec 25' },
};

export const STORE_CLOSED_LABEL = 'Store Closed';
export const NO_LABOR_PERCENT = '—';

export function isHolidayKey(v: unknown): v is HolidayKey {
  return typeof v === 'string' && (HOLIDAY_KEYS as readonly string[]).includes(v);
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** 0 = Sunday … 6 = Saturday, for a calendar date (UTC math, no time zone drift). */
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Gregorian Easter Sunday (Meeus/Jones/Butcher), as YYYY-MM-DD. */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

/** The date (YYYY-MM-DD) a repeating holiday falls on in `year`. */
export function holidayDate(key: HolidayKey, year: number): string {
  switch (key) {
    case 'new_years_day': return ymd(year, 1, 1);
    case 'independence_day': return ymd(year, 7, 4);
    case 'christmas_eve': return ymd(year, 12, 24);
    case 'christmas_day': return ymd(year, 12, 25);
    case 'easter_sunday': return easterSunday(year);
    case 'memorial_day': { // last Monday of May
      const back = (dow(year, 5, 31) + 6) % 7;
      return ymd(year, 5, 31 - back);
    }
    case 'labor_day': { // first Monday of September
      const fwd = (8 - dow(year, 9, 1)) % 7;
      return ymd(year, 9, 1 + fwd);
    }
    case 'thanksgiving': { // 4th Thursday of November
      const fwd = (11 - dow(year, 11, 1)) % 7;
      return ymd(year, 11, 1 + fwd + 21);
    }
  }
}

export function holidayLabel(key: HolidayKey): string {
  return HOLIDAYS[key].label;
}

export function holidayRule(key: HolidayKey): string {
  return HOLIDAYS[key].rule;
}

export interface OneOffClosure {
  closure_date: string; // YYYY-MM-DD
  label?: string | null;
}

export interface StoreClosures {
  oneOff: OneOffClosure[];
  holidayKeys: HolidayKey[];
}

export const NO_CLOSURES: StoreClosures = { oneOff: [], holidayKeys: [] };

/**
 * Why the store is closed on `date` (YYYY-MM-DD), or null when open.
 * One-off wins (its note, else "Store Closed"); then the first ticked holiday in key order (same as SQL).
 */
export function closureReason(date: string, closures: StoreClosures | null | undefined): string | null {
  if (!closures || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const one = closures.oneOff.find((c) => c.closure_date === date);
  if (one) return one.label?.trim() ? one.label.trim() : STORE_CLOSED_LABEL;
  const year = Number(date.slice(0, 4));
  const ticked = [...closures.holidayKeys].filter(isHolidayKey).sort();
  for (const key of ticked) {
    if (holidayDate(key, year) === date) return holidayLabel(key);
  }
  return null;
}

export function isDateClosed(date: string, closures: StoreClosures | null | undefined): boolean {
  return closureReason(date, closures) !== null;
}

/**
 * Daily labor % text. No sales (closed day, or nothing rung yet) shows a dash, never "0.0%",
 * "NaN%" or "Infinity%". Display only; the number itself comes from the caller.
 */
export function formatLaborPercent(laborPercent: number | null | undefined, sales: number | null | undefined, digits = 1): string {
  const s = Number(sales);
  const p = Number(laborPercent);
  if (!Number.isFinite(s) || s <= 0 || laborPercent == null || !Number.isFinite(p)) return NO_LABOR_PERCENT;
  return `${p.toFixed(digits)}%`;
}
