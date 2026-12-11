/**
 * Pay periods — the single source of truth for which dates a store's pay period covers.
 *
 * Moved VERBATIM out of usePayrollData.generatePayPeriods (Time Tracking / Payroll Review),
 * so Time Tracking and the employee-facing My Timecard / dashboard personal pay widgets
 * always agree. Each store's own labor_rules.pay_period_type + pay_period_start_date decide
 * the periods; when the start date is blank the default anchor 2025-11-03 is used, exactly
 * as Time Tracking has always done.
 *
 * Do not add a second copy of this math anywhere else.
 */

import {
  formatDateTimeInTimezone,
  getStartOfTodayInTimezone,
  getDateInTimezone,
  parseDateStringInTimezone,
  getEndOfDateStringInTimezone,
} from '@/utils/timezoneUtils';

export type PayPeriodType = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';

export interface PayPeriod {
  start: Date;
  end: Date;
  startDate: string;
  endDate: string;
  label: string;
}

/** Same defaults Time Tracking uses when a store has no setting. */
export const DEFAULT_PAY_PERIOD_TYPE: PayPeriodType = 'biweekly';
export const DEFAULT_PAY_PERIOD_START_DATE = '2025-11-03';

export interface PayPeriodConfig {
  pay_period_type?: string | null;
  pay_period_start_date?: string | null;
}

// DST-safe: add days using pure calendar arithmetic on date strings
// This avoids addDays/addWeeks which use 24h ms increments and break on DST boundaries
const addCalendarDays = (dateStr: string, days: number): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}-${String(result.getUTCDate()).padStart(2, '0')}`;
};

/**
 * Every pay period for a store from its anchor up to (and including) the period that
 * contains "today", newest first — exactly the list Time Tracking shows.
 */
export function buildPayPeriods(
  laborRules: PayPeriodConfig | null | undefined,
  timezone: string,
): PayPeriod[] {
  const today = getStartOfTodayInTimezone(timezone);
  const periods: PayPeriod[] = [];

  const payPeriodType = laborRules?.pay_period_type || DEFAULT_PAY_PERIOD_TYPE;
  const baseStartDateStr = laborRules?.pay_period_start_date || DEFAULT_PAY_PERIOD_START_DATE;
  const baseStart = parseDateStringInTimezone(baseStartDateStr, timezone);

  const makeLabel = (startDateStr: string, endDateStr: string) => {
    const startLabel = formatDateTimeInTimezone(
      parseDateStringInTimezone(startDateStr, timezone),
      timezone,
      { weekday: 'short', month: 'short', day: 'numeric' }
    );
    const endLabel = formatDateTimeInTimezone(
      parseDateStringInTimezone(endDateStr, timezone),
      timezone,
      { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
    );
    return `${startLabel} - ${endLabel}`;
  };

  // Dynamically calculate how many periods exist between base date and today
  const daysSinceBase = Math.max(0, Math.floor((today.getTime() - baseStart.getTime()) / 86400000));

  if (payPeriodType === 'weekly') {
    const maxPeriods = Math.floor(daysSinceBase / 7) + 1;
    for (let i = 0; i <= maxPeriods; i++) {
      const startDateStr = addCalendarDays(baseStartDateStr, i * 7);
      const endDateStr = addCalendarDays(startDateStr, 6);
      const start = parseDateStringInTimezone(startDateStr, timezone);
      const end = getEndOfDateStringInTimezone(endDateStr, timezone);

      if (start <= today) {
        periods.push({
          start, end, startDate: startDateStr, endDate: endDateStr,
          label: makeLabel(startDateStr, endDateStr),
        });
      }
    }
  } else if (payPeriodType === 'biweekly') {
    const maxPeriods = Math.floor(daysSinceBase / 14) + 1;
    for (let i = 0; i <= maxPeriods; i++) {
      const startDateStr = addCalendarDays(baseStartDateStr, i * 14);
      const endDateStr = addCalendarDays(startDateStr, 13);
      const start = parseDateStringInTimezone(startDateStr, timezone);
      const end = getEndOfDateStringInTimezone(endDateStr, timezone);

      if (start <= today) {
        periods.push({
          start, end, startDate: startDateStr, endDate: endDateStr,
          label: makeLabel(startDateStr, endDateStr),
        });
      }
    }
  } else if (payPeriodType === 'semimonthly') {
    const currentYear = Number(getDateInTimezone(today, timezone).slice(0, 4));
    const currentMonth = today.getMonth();

    for (let monthOffset = -3; monthOffset <= 0; monthOffset++) {
      const month = currentMonth + monthOffset;
      const year = currentYear + Math.floor(month / 12);
      const actualMonth = ((month % 12) + 12) % 12;
      const mm = String(actualMonth + 1).padStart(2, '0');

      const firstStartStr = `${year}-${mm}-01`;
      const firstEndStr = `${year}-${mm}-15`;
      const firstStart = parseDateStringInTimezone(firstStartStr, timezone);
      const firstEnd = getEndOfDateStringInTimezone(firstEndStr, timezone);

      if (firstStart <= today) {
        periods.push({
          start: firstStart, end: firstEnd,
          startDate: firstStartStr, endDate: firstEndStr,
          label: makeLabel(firstStartStr, firstEndStr),
        });
      }

      const secondStartStr = `${year}-${mm}-16`;
      const secondStart = parseDateStringInTimezone(secondStartStr, timezone);

      const nextMonth = new Date(Date.UTC(year, actualMonth + 1, 1));
      const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), 0));
      const lastDayStr = `${lastDay.getUTCFullYear()}-${String(lastDay.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
      const secondEnd = getEndOfDateStringInTimezone(lastDayStr, timezone);

      if (secondStart <= today) {
        periods.push({
          start: secondStart, end: secondEnd,
          startDate: secondStartStr, endDate: lastDayStr,
          label: makeLabel(secondStartStr, lastDayStr),
        });
      }
    }
  } else if (payPeriodType === 'monthly') {
    const currentYear = Number(getDateInTimezone(today, timezone).slice(0, 4));
    const currentMonth = today.getMonth();

    for (let monthOffset = -3; monthOffset <= 0; monthOffset++) {
      const month = currentMonth + monthOffset;
      const year = currentYear + Math.floor(month / 12);
      const actualMonth = ((month % 12) + 12) % 12;
      const mm = String(actualMonth + 1).padStart(2, '0');

      const startDateStr = `${year}-${mm}-01`;
      const start = parseDateStringInTimezone(startDateStr, timezone);

      const nextMonth = new Date(Date.UTC(year, actualMonth + 1, 1));
      const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), 0));
      const endDateStr = `${lastDay.getUTCFullYear()}-${String(lastDay.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
      const end = getEndOfDateStringInTimezone(endDateStr, timezone);

      if (start <= today) {
        periods.push({
          start, end, startDate: startDateStr, endDate: endDateStr,
          label: makeLabel(startDateStr, endDateStr),
        });
      }
    }
  }

  periods.reverse();
  return periods;
}

export interface ResolvedPayPeriod {
  start: Date;
  end: Date;
  startStr: string;
  endStr: string;
}

const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const lastDayOfMonth = (year: number, monthIdx: number): string => {
  const nextMonth = new Date(Date.UTC(year, monthIdx + 1, 1));
  const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), 0));
  return `${lastDay.getUTCFullYear()}-${String(lastDay.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay.getUTCDate()).padStart(2, '0')}`;
};

/**
 * The pay period `periodOffset` steps away from the current one (0 = current, -1 = previous, ...),
 * using the same list Time Tracking builds. periodOffset is clamped to 0 or negative (no future periods).
 * If someone pages back further than Time Tracking's list goes (before the anchor, or past the
 * ~4 months of semi-monthly/monthly history), the same stepping rules continue backward.
 */
export function getStorePayPeriod(
  laborRules: PayPeriodConfig | null | undefined,
  timezone: string,
  periodOffset: number = 0,
): ResolvedPayPeriod {
  const periods = buildPayPeriods(laborRules, timezone);
  const back = Math.max(0, -Math.floor(periodOffset || 0));

  let startStr: string;
  let endStr: string;

  if (periods.length > 0 && back < periods.length) {
    startStr = periods[back].startDate;
    endStr = periods[back].endDate;
  } else {
    const payPeriodType = laborRules?.pay_period_type || DEFAULT_PAY_PERIOD_TYPE;
    const baseStartDateStr = laborRules?.pay_period_start_date || DEFAULT_PAY_PERIOD_START_DATE;

    if (payPeriodType === 'weekly' || payPeriodType === 'biweekly' || periods.length === 0) {
      const len = payPeriodType === 'weekly' ? 7 : 14;
      // Index of the current period relative to the anchor (negative when today is before the anchor,
      // matching the old My Timecard behavior of stepping back from the anchor).
      const todayStr = getDateInTimezone(getStartOfTodayInTimezone(timezone), timezone);
      const diff = daysBetween(baseStartDateStr, todayStr);
      const currentIdx = Math.floor(diff / len);
      startStr = addCalendarDays(baseStartDateStr, (currentIdx - back) * len);
      endStr = addCalendarDays(startStr, len - 1);
    } else {
      // semi-monthly / monthly: continue backward from the oldest listed period
      const oldest = periods[periods.length - 1];
      const extra = back - (periods.length - 1);
      const [oy, om] = oldest.startDate.split('-').map(Number);
      if (payPeriodType === 'monthly') {
        const idx = oy * 12 + (om - 1) - extra;
        const y = Math.floor(idx / 12);
        const m = idx % 12;
        startStr = `${y}-${String(m + 1).padStart(2, '0')}-01`;
        endStr = lastDayOfMonth(y, m);
      } else {
        const halfIdx = oy * 24 + (om - 1) * 2 + (oldest.startDate.endsWith('-16') ? 1 : 0) - extra;
        const y = Math.floor(halfIdx / 24);
        const rem = halfIdx % 24;
        const m = Math.floor(rem / 2);
        const mm = String(m + 1).padStart(2, '0');
        if (rem % 2 === 0) {
          startStr = `${y}-${mm}-01`;
          endStr = `${y}-${mm}-15`;
        } else {
          startStr = `${y}-${mm}-16`;
          endStr = lastDayOfMonth(y, m);
        }
      }
    }
  }

  return {
    start: parseDateStringInTimezone(startStr, timezone),
    end: parseDateStringInTimezone(endStr, timezone),
    startStr,
    endStr,
  };
}
