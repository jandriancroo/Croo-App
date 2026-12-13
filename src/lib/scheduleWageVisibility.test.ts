import { describe, expect, it } from 'vitest';
import { hiddenShiftKey, indexHiddenLabor, indexVisibleWages, mergeHiddenLabor, scheduleWageFields } from './scheduleWageVisibility';
import { weekLaborCost } from '@/utils/laborCost';

describe('scheduleWageVisibility', () => {
  it('indexVisibleWages: can_view=false or no wage -> hidden, never a wage', () => {
    const { wages, hidden } = indexVisibleWages([
      { user_id: 'a', can_view: true, hourly_wage: '22.50' },
      { user_id: 'b', can_view: false, hourly_wage: null },
      { user_id: 'c', can_view: false, hourly_wage: 15 }, // defensive: a hidden row never yields a wage
    ]);
    expect([...wages]).toEqual([['a', 22.5]]);
    expect([...hidden].sort()).toEqual(['b', 'c']);
  });

  it('scheduleWageFields: hidden -> no wage (hours only); visible -> wage; none -> nothing', () => {
    const m = new Map([['a', { wage: 22, visible: true }], ['b', { wage: null, visible: false }], ['c', { wage: null, visible: true }]]);
    expect(scheduleWageFields(m, 'a', 'full')).toEqual({ hourly_wage: 22, wage_visible: true });
    expect(scheduleWageFields(m, 'b', 'full')).toEqual({ hourly_wage: undefined, wage_visible: false });
    expect(scheduleWageFields(m, 'c', 'full')).toEqual({ hourly_wage: 15, wage_visible: true });
    expect(scheduleWageFields(m, 'a', 'blended')).toEqual({ hourly_wage: 22, wage_visible: undefined });
    expect(scheduleWageFields(m, 'a', 'none')).toEqual({ hourly_wage: undefined, wage_visible: undefined });
  });

  it('mergeHiddenLabor adds the server dollars per day (incl. a day with no visible shifts) and drops hidden people', () => {
    const pay = weekLaborCost([
      { user_id: 'a', shift_date: '2026-12-14', start_time: '09:00', end_time: '17:00', wage: 20 },
      { user_id: 'h', shift_date: '2026-12-14', start_time: '09:00', end_time: '13:00', wage: 0 },
    ], null);
    const out = mergeHiddenLabor(pay, indexHiddenLabor([
      { labor_date: '2026-12-14', hidden_hours: 4, hidden_dollars: '200' },
      { labor_date: '2026-12-15', hidden_hours: 0, hidden_dollars: 100 },
      { labor_date: '2026-12-16', hidden_hours: 0, hidden_dollars: 0 },
    ]), new Set(['h']));
    expect(out.days).toEqual([{ date: '2026-12-14', hours: 12, cost: 360 }, { date: '2026-12-15', hours: 0, cost: 100 }]);
    expect(out.total_cost).toBe(460);
    expect(out.people.map((p) => p.user_id)).toEqual(['a']);
  });

  it('hiddenShiftKey changes only when a hidden person\'s shift changes', () => {
    const s = [{ id: '1', user_id: 'a', shift_date: 'd', start_time: '9', end_time: '5' }, { id: '2', user_id: 'h', shift_date: 'd', start_time: '9', end_time: '5' }];
    const k = hiddenShiftKey(s, new Set(['h']));
    expect(hiddenShiftKey([{ ...s[0], end_time: '6' }, s[1]], new Set(['h']))).toBe(k);
    expect(hiddenShiftKey([s[0], { ...s[1], end_time: '6' }], new Set(['h']))).not.toBe(k);
  });
});
