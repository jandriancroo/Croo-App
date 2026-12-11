/**
 * A store's break lengths from its labor_rules, and the one reader helper that recognises
 * the notes those lengths produce.
 * Meal (unpaid) break = labor_rules.meal_break_duration (blank = 30).
 * Rest (paid) break   = labor_rules.rest_break_duration (blank = 10).
 * Writers (schedule + time-clock Quick Punch, mobile EditPunchDialog, Edit Shift save) stamp
 * "<N> minute unpaid break" / "<N> minute paid break", the same note format PunchClock writes.
 * Readers (payroll, wallet, tip split, break countdown) use isUnpaidBreakNote / breakMinutesFromNote.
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

/** The two break notes a store stamps: { unpaid: "20 minute unpaid break", paid: "10 minute paid break" }. */
export function storeBreakNoteMap(rules: StoreBreakLengths | null | undefined): Record<BreakKind, string> {
  return { unpaid: storeBreakNotes('unpaid', rules), paid: storeBreakNotes('paid', rules) };
}

const UNPAID_NOTE_RE = /(\d+)\s*minute\s+unpaid/i;
const NOTE_MINUTES_RE = /(\d+)\s*minute\s+(?:un)?paid\s+break/i;

/**
 * True when a break_start/break_end note marks an unpaid meal break that comes off paid time.
 * Legacy rule kept exactly: any note containing "30 minute" (today's "30 minute unpaid break").
 * Added: a custom store meal length, "<N> minute unpaid break" (e.g. "20 minute unpaid break").
 * Rest notes ("10 minute paid break", "15 minute paid break"), blank notes and free text stay false.
 */
export function isUnpaidBreakNote(notes: string | null | undefined): boolean {
  if (!notes) return false;
  return notes.includes('30 minute') || UNPAID_NOTE_RE.test(notes);
}

/**
 * Length in minutes a break note asks for, for the on-break countdown.
 * "<N> minute (un)paid break" -> N; legacy "30 minute..." -> 30; anything else -> fallback (10, as before).
 */
export function breakMinutesFromNote(notes: string | null | undefined, fallback: number = DEFAULT_REST_BREAK_MINUTES): number {
  if (!notes) return fallback;
  if (notes.includes('30 minute')) return 30;
  const m = NOTE_MINUTES_RE.exec(notes);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}
