import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dayPay } from '@/utils/laborCost';
import { formatLaborPercent, NO_LABOR_PERCENT } from '@/lib/storeClosures';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock('@/hooks/useScheduleLaborRules', () => ({ useScheduleLaborRules: () => ({ data: null }) }));

import { useWeekLaborCost } from './useWeekLaborCost';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const shifts = [
  { id: 's1', user_id: 'gm', shift_date: '2026-12-14', start_time: '09:00', end_time: '17:00' },
  { id: 's2', user_id: 'tm', shift_date: '2026-12-14', start_time: '09:00', end_time: '17:00' },
];
const profiles = [{ id: 'gm', hourly_wage: 30 }, { id: 'tm', hourly_wage: 20 }];

describe('schedule Labor row with salary (server numbers only)', () => {
  beforeEach(() => rpc.mockReset());

  it('adds the server salary per day, zeroes the salaried person\'s shift, and dashes a closed day with no sales', async () => {
    rpc.mockImplementation(async (fn: string, args: any) => {
      if (fn === 'get_current_wage') return { data: args.p_user_id === 'gm' ? 30 : 20, error: null };
      if (fn === 'get_salary_labor') {
        expect(args).toEqual({ _location_id: 'loc', _start: '2026-12-14', _end: '2026-12-20' });
        return { data: WEEK.map((d) => ({ labor_date: d, salary_dollars: d === '2026-12-17' ? 0 : 175, salaried_user_ids: ['gm'] })), error: null };
      }
      return { data: null, error: null };
    });
    const { result } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK), { wrapper });
    await waitFor(() => expect(dayPay(result.current.pay, '2026-12-14').cost).toBe(160 + 175));
    expect(result.current.wageFor('gm', '2026-12-14')).toBe(0);
    expect(result.current.wageFor('tm', '2026-12-14')).toBe(20);
    expect(dayPay(result.current.pay, '2026-12-15').cost).toBe(175); // nobody scheduled, salary still lands
    const closed = dayPay(result.current.pay, '2026-12-17');
    expect(closed.cost).toBe(0);
    expect(formatLaborPercent(null, 0)).toBe(NO_LABOR_PERCENT);
  });

  it('no salary rows (or the RPC failing before 0144 is applied) = exactly the old hourly numbers', async () => {
    rpc.mockImplementation(async (fn: string, args: any) => {
      if (fn === 'get_current_wage') return { data: args.p_user_id === 'gm' ? 30 : 20, error: null };
      return { data: null, error: { message: 'function get_salary_labor does not exist' } };
    });
    const { result } = renderHook(() => useWeekLaborCost(shifts, profiles, 'loc', WEEK), { wrapper });
    await waitFor(() => expect(dayPay(result.current.pay, '2026-12-14').cost).toBe(240 + 160));
    expect(result.current.pay.days.length).toBe(1);
    expect(result.current.wageFor('gm', '2026-12-14')).toBe(30);
  });
});
