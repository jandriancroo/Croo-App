import { describe, expect, it } from 'vitest';
import { buildEditPunchPlan } from './editPunchSavePlan';

const tz = 'America/Los_Angeles';
const base = {
  punchDate: '2026-12-20',
  timezone: tz,
  breakRules: null,
};

describe('mobile Schedule Edit Punch all-or-nothing plan (#9)', () => {
  const punches = [
    { id: 'in', punch_type: 'clock_in', punch_time: '2026-12-20T17:00:00.000Z', notes: 'old' },
    { id: 'bs', punch_type: 'break_start', punch_time: '2026-12-20T20:00:00.000Z', notes: '30 minute unpaid break' },
    { id: 'be', punch_type: 'break_end', punch_time: '2026-12-20T20:30:00.000Z', notes: '30 minute unpaid break' },
    { id: 'out', punch_type: 'clock_out', punch_time: '2026-12-21T01:00:00.000Z', notes: null },
  ];

  it('rewrites the same rows the old save rewrote and keeps every loaded punch in expected', () => {
    const plan = buildEditPunchPlan({
      ...base,
      punches,
      clockInTime: '09:00',
      clockOutTime: '17:00',
      showClockOut: true,
      breaks: [{ id: 'bs', endId: 'be', startTime: '12:00', endTime: '12:30', type: 'unpaid' }],
    });
    expect(plan.inserts).toEqual([]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates.map((u) => u.id)).toEqual(['in', 'out', 'bs', 'be']);
    expect(plan.updates[0].notes).toBeNull();
    expect(plan.updates[1]).toMatchObject({ notes: null, is_auto_punched_out: false });
    expect(plan.updates[2].notes).toBe('30 minute unpaid break');
    expect(plan.expected.map((e) => e.id)).toEqual(['in', 'bs', 'be', 'out']);
    expect(plan.windowFrom).toBe('2026-12-20T16:59:00.000Z');
  });

  it('adds a missing clock-out and deletes a removed break', () => {
    const plan = buildEditPunchPlan({
      ...base,
      punches: punches.filter((p) => p.id !== 'out'),
      clockInTime: '09:00',
      clockOutTime: '18:00',
      showClockOut: true,
      breaks: [],
    });
    expect(plan.inserts).toEqual([{ punch_type: 'clock_out', punch_time: '2026-12-21T02:00:00.000Z', notes: null }]);
    expect(plan.deleteIds.sort()).toEqual(['be', 'bs']);
  });

  it('deletes the clock-out when it was removed', () => {
    const plan = buildEditPunchPlan({
      ...base,
      punches,
      clockInTime: '09:00',
      clockOutTime: '',
      showClockOut: false,
      breaks: [{ id: 'bs', endId: 'be', startTime: '12:00', endTime: '12:30', type: 'unpaid' }],
    });
    expect(plan.deleteIds).toEqual(['out']);
  });

  it('rolls only a clock-out earlier than clock-in to the next day', () => {
    const plan = buildEditPunchPlan({
      ...base,
      punches: [punches[0]],
      clockInTime: '22:00',
      clockOutTime: '02:00',
      showClockOut: true,
      breaks: [{ startTime: '08:30', endTime: '', type: 'paid' }],
    });
    const out = plan.inserts.find((i) => i.punch_type === 'clock_out');
    const brk = plan.inserts.find((i) => i.punch_type === 'break_start');
    expect(out?.punch_time).toBe('2026-12-21T10:00:00.000Z');
    expect(brk?.punch_time).toBe('2026-12-20T16:30:00.000Z');
  });

  it('stops the new-punch check before the next shift clock-in', () => {
    const plan = buildEditPunchPlan({
      ...base,
      punches,
      clockInTime: '09:00',
      clockOutTime: '17:00',
      showClockOut: true,
      breaks: [],
      nextClockInTime: '2026-12-21T03:00:00.000Z',
    });
    expect(plan.windowTo).toBe('2026-12-21T02:59:59.999Z');
  });
});
