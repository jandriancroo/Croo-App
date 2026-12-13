/* eslint-disable @typescript-eslint/no-explicit-any -- rpc args stand-in */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dayPay, personDayPay } from '@/utils/laborCost';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock('@/hooks/useScheduleLaborRules', () => ({ useScheduleLaborRules: () => ({ data: null }) }));

import { useWeekLaborCost } from './useWeekLaborCost';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const D = '2026-12-14';
const WEEK = [D, '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
// mgr (viewer, $22), tm ($20), adm (admin, real $41: hidden from a manager), sup (super admin, real $70)
const REAL: Record<string, number> = { mgr: 22, tm: 20, adm: 41, sup: 70 };
const shifts = [
  { id: 's1', user_id: 'mgr', shift_date: D, start_time: '09:00', end_time: '17:00' },
  { id: 's2', user_id: 'tm', shift_date: D, start_time: '09:00', end_time: '17:00' },
  { id: 's3', user_id: 'adm', shift_date: D, start_time: '09:00', end_time: '17:00' },
  { id: 's4', user_id: 'sup', shift_date: '2026-12-15', start_time: '10:00', end_time: '14:00' },
];
const profiles = [{ id: 'mgr' }, { id: 'tm' }, { id: 'adm' }, { id: 'sup' }];

/** The server, as a given viewer: ladder answers + the hidden people's real cost per day (never per person). */
function server(visible: string[]) {
  rpc.mockImplementation(async (fn: string, args: Record<string, any>) => {
    if (fn === 'get_visible_wages_batch') {
      return { data: args.p_user_ids.map((u: string) => ({ user_id: u, can_view: visible.includes(u), hourly_wage: visible.includes(u) ? REAL[u] : null })), error: null };
    }
    if (fn === 'get_schedule_hidden_labor') {
      expect(args).toEqual({ _location_id: 'loc', _start: D, _end: '2026-12-20' });
      const hiddenCost = (d: string) => shifts.filter((s) => s.shift_date === d && !visible.includes(s.user_id))
        .reduce((t, s) => t + (s.user_id === 'sup' ? 4 : 8) * REAL[s.user_id], 0);
      return { data: WEEK.map((d) => ({ labor_date: d, hidden_hours: 0, hidden_dollars: hiddenCost(d) })), error: null };
    }
    if (fn === 'get_salary_labor') return { data: [], error: null };
    return { data: null, error: { message: 'unexpected ' + fn } };
  });
}

describe('schedule wage ladder: per-person pay hidden, Day / Week totals real for every viewer', () => {
  beforeEach(() => rpc.mockReset());

  it('manager: own + lower-rank pay visible; admin + super admin hidden (no wage at all), totals = the real cost', async () => {
    server(['mgr', 'tm']);
    const { result } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK, { wageMode: 'full' }), { wrapper });
    await waitFor(() => expect(result.current.pay.total_cost).toBe(176 + 160 + 328 + 280));
    expect(dayPay(result.current.pay, D)).toEqual({ date: D, hours: 24, cost: 176 + 160 + 328 });
    expect(dayPay(result.current.pay, '2026-12-15')).toEqual({ date: '2026-12-15', hours: 4, cost: 280 });
    expect(result.current.pay.total_hours).toBe(28);
    expect(result.current.canSeePay('mgr')).toBe(true);   // own
    expect(result.current.canSeePay('tm')).toBe(true);    // lower rank
    expect(result.current.canSeePay('adm')).toBe(false);  // higher rank
    expect(result.current.canSeePay('sup')).toBe(false);
    expect(result.current.wageFor('tm', D)).toBe(20);
    expect(result.current.wageFor('adm', D)).toBe(0);     // never a placeholder $15 for a hidden person
    expect(personDayPay(result.current.pay, 'adm', D)).toBeNull(); // no per-person number exists for them
    expect(personDayPay(result.current.pay, 'tm', D)?.cost).toBe(160);
    expect(result.current.slotWageFor('adm', D)).toBe(41); // hourly chart only: hidden group's average real rate
  });

  it('totals are identical whoever looks: manager (2 hidden), admin (1 hidden), super admin (none hidden)', async () => {
    const totals: unknown[] = [];
    for (const visible of [['mgr', 'tm'], ['mgr', 'tm', 'adm'], ['mgr', 'tm', 'adm', 'sup']]) {
      rpc.mockReset();
      server(visible);
      const { result, unmount } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK, { wageMode: 'full' }), { wrapper });
      await waitFor(() => expect(result.current.pay.total_cost).toBe(944));
      totals.push(result.current.pay.days);
      unmount();
    }
    expect(totals[1]).toEqual(totals[0]);
    expect(totals[2]).toEqual(totals[0]);
  });

  it('0144 not applied yet (RPC missing): the pre-0144 reads, everyone visible, numbers exactly as before', async () => {
    rpc.mockImplementation(async (fn: string, args: Record<string, any>) => {
      if (fn === 'get_current_wage') return { data: REAL[args.p_user_id], error: null };
      return { data: null, error: { message: 'function ' + fn + ' does not exist' } };
    });
    const { result } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK, { wageMode: 'full' }), { wrapper });
    await waitFor(() => expect(result.current.pay.total_cost).toBe(944));
    expect(result.current.canSeePay('adm')).toBe(true);
    expect(rpc.mock.calls.some(([fn]) => fn === 'get_schedule_hidden_labor')).toBe(false);
  });

  it('blended (Scheduling Manager) / no wageMode: unchanged pre-ladder path', async () => {
    rpc.mockImplementation(async (fn: string) => (fn === 'get_current_wage' ? { data: 17, error: null } : { data: null, error: null }));
    const { result } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK, { wageMode: 'blended' }), { wrapper });
    await waitFor(() => expect(result.current.pay.total_cost).toBe(28 * 17));
    expect(rpc.mock.calls.some(([fn]) => fn === 'get_visible_wages_batch')).toBe(false);
  });
});
