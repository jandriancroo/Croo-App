/**
 * Edit Shift — pure save planner. Compares the form against the punches it was
 * opened with and returns ONLY the writes the manager actually asked for.
 * Untouched punches are never in the plan: they keep their exact tapped time
 * (seconds included) and get no edited_by / edited_at stamp.
 */
import { toISOStringInTimezone, getDateInTimezone } from '@/utils/timezoneUtils';
import { removedLineBreakIds, type EditBreakEntry } from './editShiftBreaks';
import { breakTypeFromNotes, formatPunchHHmm } from './editShiftModel';
import { storeBreakNoteMap, type StoreBreakLengths } from '@/lib/storeBreakLengths';

export interface ShiftEditState {
  clockInTime: string;
  clockOutTime: string;
  breaks: EditBreakEntry[];
  clockInId?: string;
  clockOutId?: string;
  shiftId?: string;
  punchIds: string[];
}

export interface PunchUpdate {
  id: string;
  punch_time?: string;
  notes?: string;
  is_auto_punched_out?: boolean;
}

export interface PunchInsert {
  punch_type: 'clock_in' | 'clock_out' | 'break_start' | 'break_end';
  punch_time: string;
  notes?: string | null;
  shift_id?: string | null;
}

export interface ExpectedPunch {
  id: string;
  punch_type: string;
  punch_time: string;
  notes: string | null;
}

export interface ShiftSavePlan {
  inserts: PunchInsert[];
  updates: PunchUpdate[];
  deleteIds: string[];
  /** Every punch the dialog opened with: the server aborts (STALE_SHIFT) if any changed or a new one appeared. */
  expected: ExpectedPunch[];
  /** Window the server checks for new punches (same rule as punchEditGuard.recheckSnapshot). */
  windowFrom: string | null;
  windowTo: string | null;
}

export interface ShiftSavePlanInput {
  dayPunches: any[];
  shiftStates: ShiftEditState[];
  /** Break lines the manager removed with the trash button (their ids are the only ones Save deletes). */
  removedBreaks?: EditBreakEntry[];
  shiftDate: string;
  timezone: string;
  /** Store being edited: only its punches are compared. */
  locationId?: string;
  /** Store's labor_rules break lengths; missing/blank = 30 meal / 10 rest (the old fixed notes). */
  breakRules?: StoreBreakLengths | null;
}

/** Default notes (store with no custom lengths). A store's own notes come from storeBreakNoteMap(breakRules). */
export const BREAK_NOTES: Record<'paid' | 'unpaid', string> = {
  unpaid: '30 minute unpaid break',
  paid: '10 minute paid break',
};

/** YYYY-MM-DD + 1 day (calendar math in UTC, so the browser's own zone never shifts it). */
export function nextDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Midnight rule: a clock-out or break earlier in the clock than the clock-in belongs to the next day. */
export function rollDate(time: string, clockInTime: string, baseDate: string): string {
  const [outHour] = time.split(':').map(Number);
  const [inHour] = clockInTime.split(':').map(Number);
  if (Number.isNaN(outHour) || Number.isNaN(inHour)) return baseDate;
  return outHour < inHour ? nextDate(baseDate) : baseDate;
}

export const indexPunches = (dayPunches: any[]): Map<string, any> =>
  new Map((dayPunches || []).filter((p: any) => p?.id).map((p: any) => [p.id, p]));

/** True when the manager changed this punch's HH:mm (or it is new). */
export function timeChanged(id: string | undefined, hhmm: string, byId: Map<string, any>, timezone: string): boolean {
  const orig = id ? byId.get(id) : undefined;
  if (!orig) return true;
  return formatPunchHHmm(orig, timezone) !== hhmm;
}

/**
 * The instant a form field stands for: the ORIGINAL timestamp when the manager left
 * the HH:mm alone (keeps seconds and real date), otherwise HH:mm on `date` in the store zone.
 */
export function resolveIso(id: string | undefined, hhmm: string, date: string, byId: Map<string, any>, timezone: string): string {
  const orig = id ? byId.get(id) : undefined;
  if (orig && !timeChanged(id, hhmm, byId, timezone)) return new Date(orig.punch_time).toISOString();
  return toISOStringInTimezone(date, hhmm, timezone);
}

/**
 * Calendar date the shift's clock-in really sits on, in the store timezone: the base for
 * the clock-in itself and the midnight rule of its breaks/clock-out. An existing shift
 * uses its ORIGINAL clock-in's date (a 12:30 AM clock-in filed under the prior business
 * day stays on its own date); a brand-new shift uses the day being edited.
 */
export function shiftBaseDate(shift: ShiftEditState, byId: Map<string, any>, shiftDate: string, timezone: string): string {
  const orig = shift.clockInId ? byId.get(shift.clockInId) : undefined;
  return orig ? getDateInTimezone(new Date(orig.punch_time), timezone) : shiftDate;
}

export function buildShiftSavePlan(input: ShiftSavePlanInput): ShiftSavePlan {
  const { dayPunches, shiftStates, removedBreaks = [], shiftDate, timezone, locationId, breakRules } = input;
  const breakNotesByType = storeBreakNoteMap(breakRules);
  const byId = indexPunches(dayPunches);
  const inserts: PunchInsert[] = [];
  const updates = new Map<string, PunchUpdate>();
  const upd = (id: string, patch: Omit<PunchUpdate, 'id'>) => updates.set(id, { ...(updates.get(id) || { id }), ...patch });

  for (const shift of shiftStates) {
    if (!shift.clockInId && !shift.clockInTime) continue;
    const base = shiftBaseDate(shift, byId, shiftDate, timezone);
    const at = (id: string | undefined, hhmm: string, date: string) => resolveIso(id, hhmm, date, byId, timezone);

    if (!shift.clockInId) {
      inserts.push({ punch_type: 'clock_in', punch_time: at(undefined, shift.clockInTime, base) });
    } else if (shift.clockInTime && timeChanged(shift.clockInId, shift.clockInTime, byId, timezone)) {
      upd(shift.clockInId, { punch_time: at(shift.clockInId, shift.clockInTime, base) });
    }

    if (shift.clockOutTime) {
      const outDate = rollDate(shift.clockOutTime, shift.clockInTime, base);
      if (shift.clockOutId) {
        if (timeChanged(shift.clockOutId, shift.clockOutTime, byId, timezone)) {
          upd(shift.clockOutId, { punch_time: at(shift.clockOutId, shift.clockOutTime, outDate), is_auto_punched_out: false });
        }
      } else {
        inserts.push({ punch_type: 'clock_out', punch_time: at(undefined, shift.clockOutTime, outDate), shift_id: shift.shiftId || null });
      }
    }

    for (const brk of shift.breaks) {
      if (!brk.startTime) continue;
      const notes = breakNotesByType[brk.type];
      const startDate = rollDate(brk.startTime, shift.clockInTime, base);
      if (brk.id) {
        if (timeChanged(brk.id, brk.startTime, byId, timezone)) upd(brk.id, { punch_time: at(brk.id, brk.startTime, startDate) });
        const origType = breakTypeFromNotes(byId.get(brk.id)?.notes);
        if (origType !== brk.type) {
          // Paid/unpaid applies to the whole line: the visible taps AND every hidden duplicate copy.
          [brk.id, ...(brk.dupStartIds || [])].forEach((id) => { if (byId.get(id)?.punch_type === 'break_start') upd(id, { notes }); });
          [brk.endId, ...(brk.dupEndIds || [])].forEach((id) => { if (id && byId.get(id)?.punch_type === 'break_end') upd(id, { notes }); });
        }
      } else {
        inserts.push({ punch_type: 'break_start', punch_time: at(undefined, brk.startTime, startDate), notes, shift_id: shift.shiftId || null });
      }

      if (brk.endTime) {
        const endDate = rollDate(brk.endTime, shift.clockInTime, base);
        if (brk.endId) {
          if (timeChanged(brk.endId, brk.endTime, byId, timezone)) upd(brk.endId, { punch_time: at(brk.endId, brk.endTime, endDate) });
        } else {
          inserts.push({ punch_type: 'break_end', punch_time: at(undefined, brk.endTime, endDate), notes, shift_id: shift.shiftId || null });
        }
      }
    }
  }

  const deleteIds = removedLineBreakIds(dayPunches, removedBreaks);
  return { inserts, updates: [...updates.values()], deleteIds, ...expectedSnapshot(dayPunches, locationId) };
}

/** The punches the dialog opened with, exactly as loaded, plus the window the server re-checks. */
export function expectedSnapshot(dayPunches: any[], locationId?: string): Pick<ShiftSavePlan, 'expected' | 'windowFrom' | 'windowTo'> {
  const rows = (dayPunches || []).filter((p: any) => p?.id && (!locationId || !p.location_id || p.location_id === locationId));
  if (rows.length === 0) return { expected: [], windowFrom: null, windowTo: null };
  const first = Math.min(...rows.map((p: any) => new Date(p.punch_time).getTime()));
  return {
    expected: rows.map((p: any) => ({ id: p.id, punch_type: p.punch_type, punch_time: p.punch_time, notes: p.notes ?? null })),
    windowFrom: new Date(first - 60_000).toISOString(),
    windowTo: new Date(first + 18 * 3600_000).toISOString(),
  };
}

export const planIsEmpty = (p: ShiftSavePlan) => p.inserts.length === 0 && p.updates.length === 0 && p.deleteIds.length === 0;
