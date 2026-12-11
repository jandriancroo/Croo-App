/**
 * Edit Shift — pure model: turns one employee-day of raw punches into the shift
 * cards the form edits. No database access. Raw punches are never changed here.
 */
import { findShiftStartClockIns } from '@/utils/payrollDayBucketing';
import { collapseDuplicateBreaks, type EditBreakEntry } from './editShiftBreaks';

export interface EditShiftData {
  clockIn: any;
  clockOut: any | null;
  breaks: EditBreakEntry[];
  /** Every punch id that belongs to this shift card (visible or hidden). */
  punchIds: string[];
}

export const sortPunches = (dayPunches: any[]): any[] =>
  [...(dayPunches || [])].sort((a: any, b: any) => new Date(a.punch_time).getTime() - new Date(b.punch_time).getTime());

/** HH:mm of a punch in the store timezone. */
export const formatPunchHHmm = (punch: any, timezone: string): string => {
  if (!punch) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(punch.punch_time));
};

/** Paid/unpaid read from a break_start's notes (same rule the form always used). */
export const breakTypeFromNotes = (notes: string | null | undefined): 'paid' | 'unpaid' => {
  const n = (notes || '').toLowerCase();
  return n.includes('30 minute') || n.includes('meal') || n.includes('unpaid') ? 'unpaid' : 'paid';
};

export function buildEditShifts(dayPunches: any[], timezone: string): EditShiftData[] {
  const sortedPunches = sortPunches(dayPunches);
  const shiftStartClockIns: any[] = findShiftStartClockIns(sortedPunches);
  const fmt = (p: any) => formatPunchHHmm(p, timezone);
  const allClockOuts = sortedPunches.filter((p: any) => p.punch_type === 'clock_out');
  const allBreakStarts = sortedPunches.filter((p: any) => p.punch_type === 'break_start');
  const allBreakEnds = sortedPunches.filter((p: any) => p.punch_type === 'break_end');
  const allClockIns = sortedPunches.filter((p: any) => p.punch_type === 'clock_in');

  const shifts: EditShiftData[] = [];

  for (let s = 0; s < shiftStartClockIns.length; s++) {
    const clockIn = shiftStartClockIns[s];
    const clockInMs = new Date(clockIn.punch_time).getTime();
    const nextShiftStart = shiftStartClockIns[s + 1];
    const nextShiftMs = nextShiftStart ? new Date(nextShiftStart.punch_time).getTime() : Infinity;

    const clockOut = allClockOuts.find((co: any) => {
      const coMs = new Date(co.punch_time).getTime();
      return coMs > clockInMs && coMs <= nextShiftMs;
    }) || null;

    const shiftBreakStarts = allBreakStarts.filter((bs: any) => {
      const bsMs = new Date(bs.punch_time).getTime();
      return bsMs > clockInMs && bsMs < nextShiftMs;
    });

    const usedEndIds = new Set<string>();
    const breakEntries: EditBreakEntry[] = [];

    for (let i = 0; i < shiftBreakStarts.length; i++) {
      const start = shiftBreakStarts[i];
      const startMs = new Date(start.punch_time).getTime();
      const nextBreakStart = shiftBreakStarts[i + 1];
      const nextBreakMs = nextBreakStart ? new Date(nextBreakStart.punch_time).getTime() : nextShiftMs;

      let matchingEnd = allBreakEnds.find((end: any) => {
        if (usedEndIds.has(end.id)) return false;
        const endMs = new Date(end.punch_time).getTime();
        return endMs > startMs && endMs < nextBreakMs;
      });

      if (!matchingEnd) {
        matchingEnd = allClockIns.find((ci: any) => {
          if (usedEndIds.has(ci.id)) return false;
          if (shiftStartClockIns.includes(ci)) return false;
          const endMs = new Date(ci.punch_time).getTime();
          return endMs > startMs && endMs < nextBreakMs;
        });
      }

      if (matchingEnd) usedEndIds.add(matchingEnd.id);

      // Duplicate End Break tap (same minute as this break's end, inside this break's window):
      // rides along hidden on this line, mirroring the duplicate Start Break rule.
      const dupEndIds: string[] = [];
      if (matchingEnd?.punch_type === 'break_end') {
        const endHHmm = fmt(matchingEnd);
        allBreakEnds.forEach((end: any) => {
          if (usedEndIds.has(end.id)) return;
          const endMs = new Date(end.punch_time).getTime();
          if (endMs > startMs && endMs < nextBreakMs && fmt(end) === endHHmm) {
            usedEndIds.add(end.id);
            dupEndIds.push(end.id);
          }
        });
      }

      breakEntries.push({
        id: start.id,
        endId: matchingEnd?.id,
        startTime: fmt(start) || '12:00',
        endTime: matchingEnd ? fmt(matchingEnd) : '',
        type: breakTypeFromNotes(start.notes),
        ...(dupEndIds.length ? { dupEndIds } : {}),
      });
    }

    const punchIds = [clockIn.id];
    if (clockOut) punchIds.push(clockOut.id);
    shiftBreakStarts.forEach((bs: any) => punchIds.push(bs.id));
    [...usedEndIds].forEach((id) => punchIds.push(id));

    // Display only: identical duplicate break rows show as one line that carries all their ids.
    shifts.push({ clockIn, clockOut, breaks: collapseDuplicateBreaks(breakEntries), punchIds });
  }

  return shifts;
}
