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

describe('Fix B: Save never deletes a break tap the manager did not remove', () => {
  // Extra End Break tap 20 minutes after the real one: no start of its own -> "Other punches".
  const withStray = [
    p('in', 'clock_in', `${DAY}T09:00:17`),
    p('bs', 'break_start', `${DAY}T12:00:41`, '30 minute unpaid break'),
    p('be', 'break_end', `${DAY}T12:30:05`, '30 minute unpaid break'),
    p('be-stray', 'break_end', `${DAY}T12:50:11`, '30 minute unpaid break'),
    p('out', 'clock_out', `${DAY}T17:00:59`),
  ];
  // Double-tapped End Break: two break_end taps in the same minute.
  const doubleEnd = [
    p('in', 'clock_in', `${DAY}T09:00:17`),
    p('bs', 'break_start', `${DAY}T12:00:41`, '30 minute unpaid break'),
    p('be1', 'break_end', `${DAY}T12:30:05`, '30 minute unpaid break'),
    p('be2', 'break_end', `${DAY}T12:30:48`, '30 minute unpaid break'),
    p('out', 'clock_out', `${DAY}T17:00:59`),
  ];

  it('an extra End Break under Other punches is kept on a clock-out-only edit', () => {
    const st = openForm(withStray);
    expect(st[0].punchIds).not.toContain('be-stray'); // shows under Other punches
    st[0].clockOutTime = '17:15';
    const plan = buildShiftSavePlan({ dayPunches: withStray, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates.map((u) => u.id)).toEqual(['out']);
  });

  it('a duplicate End Break in the same minute rides along hidden on the break line and is kept', () => {
    const st = openForm(doubleEnd);
    expect(st[0].breaks).toHaveLength(1);
    expect(st[0].breaks[0]).toMatchObject({ id: 'bs', endId: 'be1', dupEndIds: ['be2'] });
    expect(st[0].punchIds).toContain('be2'); // not stranded under Other punches
    st[0].clockOutTime = '17:15';
    const plan = buildShiftSavePlan({ dayPunches: doubleEnd, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates.find((u) => u.id === 'be2')).toBeUndefined();
  });

  it('editing that line\'s end moves only the visible end; the hidden duplicate stays as tapped', () => {
    const st = openForm(doubleEnd);
    st[0].breaks = st[0].breaks.map((b) => ({ ...b, endTime: '12:35' }));
    const plan = buildShiftSavePlan({ dayPunches: doubleEnd, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.updates).toEqual([{ id: 'be1', punch_time: new Date(`${DAY}T12:35:00-08:00`).toISOString() }]);
    expect(plan.deleteIds).toEqual([]);
  });

  it('removing a break line deletes exactly that line\'s break ids (incl. its hidden duplicate end)', () => {
    const st = openForm(doubleEnd);
    const removed = st[0].breaks;
    st[0].breaks = [];
    const plan = buildShiftSavePlan({ dayPunches: doubleEnd, shiftStates: st, removedBreaks: removed, shiftDate: DAY, timezone: TZ });
    expect(plan.deleteIds.sort()).toEqual(['be1', 'be2', 'bs']);
  });

  it('a clock-in used as a break end is never deleted, even when its line is removed', () => {
    const clockInEnd = [
      p('in', 'clock_in', `${DAY}T09:00:17`),
      p('bs', 'break_start', `${DAY}T12:00:41`),
      p('back', 'clock_in', `${DAY}T12:10:02`),
      p('out', 'clock_out', `${DAY}T17:00:59`),
    ];
    const st = openForm(clockInEnd);
    expect(st[0].breaks[0]).toMatchObject({ id: 'bs', endId: 'back' });
    const removed = st[0].breaks;
    st[0].breaks = [];
    const plan = buildShiftSavePlan({ dayPunches: clockInEnd, shiftStates: st, removedBreaks: removed, shiftDate: DAY, timezone: TZ });
    expect(plan.deleteIds).toEqual(['bs']);
  });
});

describe('Fix F: paid/unpaid on a doubled break changes every copy', () => {
  it('collapsed double-tapped break switched unpaid -> paid updates notes on every start and end copy', () => {
    const doubled = [
      p('in', 'clock_in', `${DAY}T09:00:17`),
      p('s1', 'break_start', `${DAY}T12:00:10`, '30 minute unpaid break'),
      p('s2', 'break_start', `${DAY}T12:00:40`, '30 minute unpaid break'),
      p('e1', 'break_end', `${DAY}T12:30:05`, '30 minute unpaid break'),
      p('e2', 'break_end', `${DAY}T12:30:33`, '30 minute unpaid break'),
      p('out', 'clock_out', `${DAY}T17:00:59`),
    ];
    const st = openForm(doubled);
    expect(st[0].breaks).toHaveLength(1); // one visible line carrying all four taps
    st[0].breaks = st[0].breaks.map((b) => ({ ...b, type: 'paid' as const }));
    const plan = buildShiftSavePlan({ dayPunches: doubled, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.updates.map((u) => u.id).sort()).toEqual(['e1', 'e2', 's1', 's2']);
    expect(plan.updates.every((u) => u.notes === '10 minute paid break' && u.punch_time === undefined)).toBe(true);
    expect(plan.deleteIds).toEqual([]);
  });
});

describe('Fix H: an after-midnight clock-in keeps its real date', () => {
  // Overnight worker: clocks in 12:30 AM on Dec 9, filed under business day Dec 8.
  const night = [
    p('in', 'clock_in', '2026-12-09T00:30:17'),
    p('bs', 'break_start', '2026-12-09T03:00:12', '10 minute paid break'),
    p('be', 'break_end', '2026-12-09T03:10:44', '10 minute paid break'),
    p('out', 'clock_out', '2026-12-09T06:00:31'),
  ];

  it('untouched -> nothing written', () => {
    const plan = buildShiftSavePlan({ dayPunches: night, shiftStates: openForm(night), shiftDate: DAY, timezone: TZ });
    expect(planIsEmpty(plan)).toBe(true);
  });

  it('edited to 00:45 -> saved on Dec 9 (its real date), not moved back to Dec 8', () => {
    const st = openForm(night);
    st[0].clockInTime = '00:45';
    const plan = buildShiftSavePlan({ dayPunches: night, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.updates).toEqual([{ id: 'in', punch_time: new Date('2026-12-09T00:45:00-08:00').toISOString() }]);
  });

  it('its breaks and clock-out roll from the real date too', () => {
    const st = openForm(night);
    st[0].clockOutTime = '06:15';
    st[0].breaks = st[0].breaks.map((b) => ({ ...b, startTime: '03:05' }));
    const plan = buildShiftSavePlan({ dayPunches: night, shiftStates: st, shiftDate: DAY, timezone: TZ });
    const byId = Object.fromEntries(plan.updates.map((u) => [u.id, u.punch_time]));
    expect(byId.out).toBe(new Date('2026-12-09T06:15:00-08:00').toISOString());
    expect(byId.bs).toBe(new Date('2026-12-09T03:05:00-08:00').toISOString());
  });
});

describe('Fix G (plan): the save carries the exact punches the dialog opened with', () => {
  it('expected = every loaded punch (id, type, exact time, notes) and the re-check window', () => {
    const st = openForm(shift);
    st[0].clockOutTime = '17:30';
    const plan = buildShiftSavePlan({ dayPunches: shift, shiftStates: st, shiftDate: DAY, timezone: TZ });
    expect(plan.expected).toEqual(shift.map((x) => ({ id: x.id, punch_type: x.punch_type, punch_time: x.punch_time, notes: x.notes })));
    expect(plan.windowFrom).toBe(new Date(new Date(`${DAY}T09:00:17-08:00`).getTime() - 60_000).toISOString());
    expect(plan.windowTo).toBe(new Date(new Date(`${DAY}T09:00:17-08:00`).getTime() + 18 * 3600_000).toISOString());
  });
});

describe('Edit Shift save stamps each store own break lengths (labor_rules)', () => {
  const noBreak = [p('in', 'clock_in', `${DAY}T09:00:17`), p('out', 'clock_out', `${DAY}T17:00:59`)];
  const addBreak = (breakRules?: { meal_break_duration?: number | null; rest_break_duration?: number | null } | null, type: 'paid' | 'unpaid' = 'unpaid') => {
    const st = openForm(noBreak);
    st[0].breaks = [{ startTime: '12:00', endTime: '12:45', type } as any];
    return buildShiftSavePlan({ dayPunches: noBreak, shiftStates: st, shiftDate: DAY, timezone: TZ, breakRules });
  };

  it('no rules / blank / 30-10 store: same legacy notes as before', () => {
    for (const r of [undefined, null, { meal_break_duration: null, rest_break_duration: null }, { meal_break_duration: 30, rest_break_duration: 10 }]) {
      expect(addBreak(r).inserts.filter((i) => i.punch_type === 'break_start').map((i) => i.notes)).toEqual(['30 minute unpaid break']);
      expect(addBreak(r, 'paid').inserts.filter((i) => i.punch_type === 'break_start').map((i) => i.notes)).toEqual(['10 minute paid break']);
    }
  });

  it('a 20/15 store stamps 20 minute unpaid / 15 minute paid, on both break taps', () => {
    const rules = { meal_break_duration: 20, rest_break_duration: 15 };
    expect(addBreak(rules).inserts.filter((i) => i.punch_type.startsWith('break')).map((i) => i.notes)).toEqual(['20 minute unpaid break', '20 minute unpaid break']);
    expect(addBreak(rules, 'paid').inserts.filter((i) => i.punch_type.startsWith('break')).map((i) => i.notes)).toEqual(['15 minute paid break', '15 minute paid break']);
  });

  it('switching an existing break unpaid -> paid on a 45/15 store writes the store rest note', () => {
    const st = openForm(shift);
    st[0].breaks = st[0].breaks.map((b) => ({ ...b, type: 'paid' as const }));
    const plan = buildShiftSavePlan({ dayPunches: shift, shiftStates: st, shiftDate: DAY, timezone: TZ, breakRules: { meal_break_duration: 45, rest_break_duration: 15 } });
    expect(plan.updates.map((u) => u.notes)).toEqual(['15 minute paid break', '15 minute paid break']);
  });

  it('a custom-length unpaid note still opens as unpaid in the form (no save, no write)', () => {
    const custom = [
      p('in', 'clock_in', `${DAY}T09:00:17`),
      p('bs', 'break_start', `${DAY}T12:00:41`, '20 minute unpaid break'),
      p('be', 'break_end', `${DAY}T12:20:05`, '20 minute unpaid break'),
      p('out', 'clock_out', `${DAY}T17:00:59`),
    ];
    const st = openForm(custom);
    expect(st[0].breaks[0].type).toBe('unpaid');
    expect(planIsEmpty(buildShiftSavePlan({ dayPunches: custom, shiftStates: st, shiftDate: DAY, timezone: TZ, breakRules: { meal_break_duration: 20 } }))).toBe(true);
  });
});
