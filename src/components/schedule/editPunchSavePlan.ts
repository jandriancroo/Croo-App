/**
 * Mobile Schedule Edit Punch — pure save planner (Scheduling & Labor #9, Jordan Dec 26 2026).
 * Builds the ONE all-or-nothing save_shift_edits call (the same function Time Tracking's Edit Shift uses).
 * It lists exactly the writes the old row-by-row save made, so what gets saved does not change;
 * only the way it is saved does: every insert, update and delete now commits together or not at all.
 *
 * Kept from the old save:
 * - clock-in / clock-out rows are rewritten with notes cleared; a clock-out edit clears is_auto_punched_out.
 * - break rows are rewritten with this store's "<N> minute paid|unpaid break" note.
 * - only clock_out can roll past midnight; breaks and clock-in stay on the shift's date.
 * - a removed clock-out, and break_start / break_end rows no longer in the form, are deleted.
 */
import { addDays } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { parseDateStringInTimezone, toISOStringInTimezone } from '@/utils/timezoneUtils';
import { storeBreakNotes, type StoreBreakLengths } from '@/lib/storeBreakLengths';

export interface EditPunchRow {
  id: string;
  punch_time: string;
  punch_type: string;
  notes?: string | null;
}

export interface EditPunchBreak {
  id?: string;
  endId?: string;
  startTime: string;
  endTime: string;
  type: 'paid' | 'unpaid';
}

export interface EditPunchPlanInput {
  punches: EditPunchRow[];
  clockInTime: string;
  clockOutTime: string;
  showClockOut: boolean;
  breaks: EditPunchBreak[];
  punchDate: string;
  timezone: string;
  breakRules: StoreBreakLengths | null | undefined;
  /** Next clock-in after this stretch, if the dialog saw one. New punches at or after it belong to another shift. */
  nextClockInTime?: string | null;
}

export interface EditPunchPlan {
  inserts: Array<{ punch_type: string; punch_time: string; notes: string | null }>;
  updates: Array<{ id: string; punch_time: string; notes: string | null; is_auto_punched_out?: boolean }>;
  deleteIds: string[];
  expected: Array<{ id: string; punch_type: string; punch_time: string; notes: string | null }>;
  windowFrom: string | null;
  windowTo: string | null;
}

export function buildEditPunchPlan(input: EditPunchPlanInput): EditPunchPlan {
  const { punches, clockInTime, clockOutTime, showClockOut, breaks, punchDate, timezone, breakRules } = input;
  const resolveDate = (type: string, timeStr: string) => {
    if (type !== 'clock_out' || !clockInTime) return punchDate;
    const [outHour] = timeStr.split(':').map(Number);
    const [inHour] = clockInTime.split(':').map(Number);
    if (outHour < inHour) {
      return formatInTimeZone(addDays(parseDateStringInTimezone(punchDate, timezone), 1), timezone, 'yyyy-MM-dd');
    }
    return punchDate;
  };

  const wanted: Array<{ type: string; time: string; existingId?: string; notes?: string }> = [];
  const clockIn = punches.find((p) => p.punch_type === 'clock_in');
  if (clockInTime) wanted.push({ type: 'clock_in', time: clockInTime, existingId: clockIn?.id });
  const clockOut = punches.find((p) => p.punch_type === 'clock_out');
  if (showClockOut && clockOutTime) wanted.push({ type: 'clock_out', time: clockOutTime, existingId: clockOut?.id });
  for (const brk of breaks) {
    if (brk.startTime) {
      const notes = storeBreakNotes(brk.type, breakRules);
      wanted.push({ type: 'break_start', time: brk.startTime, existingId: brk.id, notes });
      if (brk.endTime) wanted.push({ type: 'break_end', time: brk.endTime, existingId: brk.endId, notes });
    }
  }

  const inserts: EditPunchPlan['inserts'] = [];
  const updates: EditPunchPlan['updates'] = [];
  for (const w of wanted) {
    const punchTime = toISOStringInTimezone(resolveDate(w.type, w.time), w.time, timezone);
    if (w.existingId) {
      updates.push({
        id: w.existingId,
        punch_time: punchTime,
        notes: w.notes || null,
        ...(w.type === 'clock_out' ? { is_auto_punched_out: false } : {}),
      });
    } else {
      inserts.push({ punch_type: w.type, punch_time: punchTime, notes: w.notes || null });
    }
  }

  const deleteIds: string[] = [];
  if (!showClockOut && clockOut) deleteIds.push(clockOut.id);
  const keptStarts = new Set(breaks.map((b) => b.id).filter(Boolean));
  const keptEnds = new Set(breaks.map((b) => b.endId).filter(Boolean));
  for (const p of punches.filter((p) => p.punch_type === 'break_start')) if (!keptStarts.has(p.id)) deleteIds.push(p.id);
  for (const p of punches.filter((p) => p.punch_type === 'break_end')) if (!keptEnds.has(p.id)) deleteIds.push(p.id);

  const expected = punches.map((p) => ({ id: p.id, punch_type: p.punch_type, punch_time: p.punch_time, notes: p.notes ?? null }));
  let windowFrom: string | null = null;
  let windowTo: string | null = null;
  if (punches.length > 0) {
    const times = punches.map((p) => new Date(p.punch_time).getTime());
    windowFrom = new Date(Math.min(...times) - 60_000).toISOString();
    const next = input.nextClockInTime ? new Date(input.nextClockInTime).getTime() : null;
    // Stop the "new punch appeared" check before the next shift's clock-in.
    windowTo = next !== null
      ? new Date(next - 1).toISOString()
      : new Date(Math.max(...times) + 18 * 3600_000).toISOString();
  }
  return { inserts, updates, deleteIds: [...new Set(deleteIds)], expected, windowFrom, windowTo };
}
