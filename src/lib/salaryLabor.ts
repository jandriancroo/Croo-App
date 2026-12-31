/**
 * Salary (RC-123, migration 0144) — client helpers only. ALL salary math lives in the database
 * (public._salary_labor_for_date: weekly salary / open days that week, $0 on closed days).
 * The client never divides a salary: it only adds the server's per-day dollars and zeroes the
 * hourly cost of people the server says are salaried that day (their pay is in the salary already).
 */
import type { WeekPay } from '@/utils/laborCost';

/** One row of public.get_salary_labor(location, start, end). */
export interface SalaryLaborDay {
  labor_date: string;
  salary_dollars: number;
  salaried_user_ids: string[];
}

export interface SalaryIndex {
  byDate: Map<string, { dollars: number; users: Set<string> }>;
}

export const EMPTY_SALARY_INDEX: SalaryIndex = { byDate: new Map() };

export function indexSalaryLabor(rows: SalaryLaborDay[] | null | undefined): SalaryIndex {
  const byDate = new Map<string, { dollars: number; users: Set<string> }>();
  for (const r of rows ?? []) {
    if (!r?.labor_date) continue;
    byDate.set(r.labor_date, { dollars: Number(r.salary_dollars) || 0, users: new Set(r.salaried_user_ids ?? []) });
  }
  return { byDate };
}

/** True when the server says this person is on salary that day (their shifts cost $0 hourly). */
export function isSalariedOn(idx: SalaryIndex, userId: string | null | undefined, date: string): boolean {
  return !!userId && !!idx.byDate.get(date)?.users.has(userId);
}

/** The server's salary dollars for one store-day (0 when none or closed). */
export function salaryDollarsOn(idx: SalaryIndex, date: string): number {
  return idx.byDate.get(date)?.dollars ?? 0;
}

/**
 * Week pay + the server's salary dollars per day (adds a 0-hour day when nobody is scheduled,
 * because salary posts on every open day). Mirrors _schedule_week_labor_check: day cost = hourly + salary.
 */
export function addSalaryToWeekPay(pay: WeekPay, idx: SalaryIndex): WeekPay {
  if (idx.byDate.size === 0) return pay;
  const days = new Map(pay.days.map((d) => [d.date, { ...d }]));
  let added = 0;
  for (const [date, v] of idx.byDate) {
    if (!v.dollars) continue;
    const d = days.get(date) ?? { date, hours: 0, cost: 0 };
    d.cost += v.dollars;
    days.set(date, d);
    added += v.dollars;
  }
  if (!added) return pay;
  return {
    ...pay,
    total_cost: pay.total_cost + added,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** Display helper only (never used for labor): weekly salary as a yearly figure. */
export function yearlyFromWeekly(weekly: number): number {
  return Math.round(weekly * 52 * 100) / 100;
}

/** Validation for the Edit Wage salary form. Server enforces the same rules. */
export function salaryFormError(input: { weekly: string; startDate: string; today: string; locationId: string | null | undefined; /** #10: earliest allowed start (first-time salary, open current pay period). Defaults to today. */ earliestStart?: string | null }): string | null {
  const w = Number(input.weekly);
  if (!input.weekly || !Number.isFinite(w) || w <= 0) return 'Enter a weekly salary above $0';
  if (w > 100000) return 'Weekly salary looks too high';
  if (!input.startDate) return 'Pick a start date';
  const earliest = input.earliestStart && input.earliestStart < input.today ? input.earliestStart : input.today;
  if (input.startDate < earliest) {
    return earliest < input.today
      ? `Start date can't be before ${earliest}, the start of the current pay period`
      : 'Start date must be today or later so past labor never changes';
  }
  if (!input.locationId) return 'Pick the store this salary books to';
  return null;
}

/** yyyy-mm-dd minus n days (UTC-safe; dates only). */
export function shiftDate(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + days * 864e5;
  return new Date(t).toISOString().slice(0, 10);
}
