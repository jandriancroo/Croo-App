/**
 * Mobile schedule EditPunchDialog: break length for a store, from its labor_rules.
 * Meal (unpaid) break = labor_rules.meal_break_duration (blank = 30).
 * Rest (paid) break   = labor_rules.rest_break_duration (blank = 10).
 * Used for the form's minimum-length check and the "<N> minute <type> break" note,
 * the same note format PunchClock writes, so break enforcement reads the right length.
 */
export interface StoreBreakLengths {
  meal_break_duration?: number | null;
  rest_break_duration?: number | null;
}

export const DEFAULT_MEAL_BREAK_MINUTES = 30;
export const DEFAULT_REST_BREAK_MINUTES = 10;

export type BreakKind = 'paid' | 'unpaid';

function positiveOr(value: number | null | undefined, fallback: number): number {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Minimum minutes this store requires for a break of this kind. */
export function storeBreakMinutes(kind: BreakKind, rules: StoreBreakLengths | null | undefined): number {
  return kind === 'unpaid'
    ? positiveOr(rules?.meal_break_duration, DEFAULT_MEAL_BREAK_MINUTES)
    : positiveOr(rules?.rest_break_duration, DEFAULT_REST_BREAK_MINUTES);
}

/** Note stamped on break_start / break_end, e.g. "20 minute unpaid break". */
export function storeBreakNotes(kind: BreakKind, rules: StoreBreakLengths | null | undefined): string {
  return `${storeBreakMinutes(kind, rules)} minute ${kind} break`;
}
