import { describe, it, expect } from 'vitest';
import { buildEditShifts } from './editShiftModel';
import { buildShiftSavePlan, planIsEmpty, type ShiftEditState } from './editShiftSavePlan';
import { formatPunchHHmm } from './editShiftModel';

const TZ = 'America/Los_Angeles';
const DAY = '2026-12-08'; // PST, UTC-8
const p = (id: string, punch_type: string, local: string, notes: string | null = null) => ({
  id, punch_type, punch_time: new Date(`${local}-08:00`).toISOString(), notes,
});

/** Open the form state exactly like EditShiftForm does. */
function openForm(dayPunches: any[]): ShiftEditState[] {
  return buildEditShifts(dayPunches, TZ).map((s) => ({
    clockInTime: formatPunchHHmm(s.clockIn, TZ),
    clockOutTime: formatPunchHHmm(s.clockOut, TZ),
    breaks: s.breaks,
    clockInId: s.clockIn?.id,
    clockOutId: s.clockOut?.id,
    shiftId: s.clockIn?.shift_id || undefined,
    punchIds: s.punchIds,
  }));
}

// A normal shift; every tap has real seconds (:17 etc.).
const shift = [
  p('in', 'clock_in', `${DAY}T09:00:17`),
  p('bs', 'break_start', `${DAY}T12:00:41`, '30 minute unpaid break'),
  p('be', 'break_end', `${DAY}T12:30:05`, '30 minute unpaid break'),
  p('out', 'clock_out', `${DAY}T17:00:59`),
];

describe('Fix A: Save writes only what the manager changed', () => {
  it('no edits -> empty plan (nothing rewritten)', () => {
    const plan = buildShiftSavePlan({ dayPunches: shift, shiftStates: openForm(shift), shiftDate: DAY, timezone: TZ });
    expect(planIsEmpty(plan)).toBe(true);
  });

  it('changing only the clock-out writes exactly that one punch; untouched punches keep their seconds', () => {
    const st = openForm(shift);
    st[0].clockOutTime = '17:30';
    const plan = buildShiftSavePlan({ dayPunches: shift, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.inserts).toEqual([]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]).toEqual({ id: 'out', punch_time: new Date(`${DAY}T17:30:00-08:00`).toISOString(), is_auto_punched_out: false });
    // clock-in (09:00:17) and the break taps are not in the plan at all -> no edited_by/edited_at, seconds untouched
    expect(plan.updates.find((u) => ['in', 'bs', 'be'].includes(u.id))).toBeUndefined();
  });

  it("a break type change rewrites only that break's notes, not its time", () => {
    const st = openForm(shift);
    st[0].breaks = st[0].breaks.map((b) => ({ ...b, type: 'paid' as const }));
    const plan = buildShiftSavePlan({ dayPunches: shift, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.updates).toEqual([
      { id: 'bs', notes: '10 minute paid break' },
      { id: 'be', notes: '10 minute paid break' },
    ]);
  });
});
