import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';

const calls = vi.hoisted(() => ({ log: [] as any[], result: { data: [] as any[], error: null as any } }));
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string) => {
    const q: any = {};
    for (const m of ['select', 'eq', 'in', 'lte', 'gte', 'order']) q[m] = (...args: any[]) => { calls.log.push([m, ...args]); return q; };
    q.then = (resolve: any) => resolve(calls.result);
    calls.log.push(['from', table]);
    return q;
  };
  return { supabase: { from: chain } };
});

import { isMissingColumnError, isMissingTableError, useScheduleTemporaryAvailability } from './useTemporaryAvailability';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

beforeEach(() => { calls.log = []; calls.result = { data: [], error: null }; });

describe('useScheduleTemporaryAvailability', () => {
  it('asks only for blocks of people on this schedule that touch this week, and maps them to the time-off shape', async () => {
    calls.result = { data: [{ id: 'a', user_id: 'u1', name: 'Spring Break', start_date: '2027-03-10', end_date: '2027-03-16' }], error: null };
    const { result } = renderHook(() => useScheduleTemporaryAvailability(['u2', 'u1', 'unassigned', 'u1'], '2027-03-15', '2027-03-21'), { wrapper });
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(result.current[0]).toMatchObject({ request_type: 'temporary_availability', time_scope: 'multi_day', start_date: '2027-03-10', end_date: '2027-03-16' });
    expect(calls.log).toContainEqual(['from', 'temporary_availability_blocks']);
    expect(calls.log).toContainEqual(['in', 'user_id', ['u1', 'u2']]);
    expect(calls.log).toContainEqual(['lte', 'start_date', '2027-03-21']);
    expect(calls.log).toContainEqual(['gte', 'end_date', '2027-03-15']);
  });

  it('a block with windows turns into per-date requests with the blocked hours; a full-day block stays one request', async () => {
    calls.result = { data: [
      { id: 'w', user_id: 'u1', name: 'Classes', start_date: '2027-03-10', end_date: '2027-03-30', weekly_windows: { monday: { available: true, blocks: [{ start: '08:00', end: '12:00' }] } } },
      { id: 'f', user_id: 'u2', name: 'Spring Break', start_date: '2027-03-10', end_date: '2027-03-16', weekly_windows: null },
    ], error: null };
    const { result } = renderHook(() => useScheduleTemporaryAvailability(['u1', 'u2'], '2027-03-15', '2027-03-21'), { wrapper });
    await waitFor(() => expect(result.current).toHaveLength(2));
    expect(result.current.find((r) => r.user_id === 'u1')).toMatchObject({ start_date: '2027-03-15', time_scope: 'partial_day', start_time: '08:00:00', end_time: '12:00:00' });
    expect(result.current.find((r) => r.user_id === 'u2')).toMatchObject({ time_scope: 'multi_day', start_date: '2027-03-10', end_date: '2027-03-16' });
  });

  it('asks for weekly_windows, and falls back to full days if that column is not there (not applied / rolled back)', async () => {
    calls.result = { data: null as any, error: { code: '42703', message: 'column temporary_availability_blocks.weekly_windows does not exist' } };
    const { result } = renderHook(() => useScheduleTemporaryAvailability(['u1'], '2027-03-15', '2027-03-21'), { wrapper });
    await waitFor(() => expect(calls.log.filter((c) => c[0] === 'select').length).toBe(2));
    expect(calls.log.filter((c) => c[0] === 'select')[0][1]).toContain('weekly_windows');
    expect(calls.log.filter((c) => c[0] === 'select')[1][1]).not.toContain('weekly_windows');
    expect(result.current).toEqual([]);
    expect(isMissingColumnError({ code: '42703' })).toBe(true);
    expect(isMissingColumnError({ code: '42501', message: 'permission denied' })).toBe(false);
  });

  it('returns nothing (no crash) while the table does not exist yet', async () => {
    calls.result = { data: null as any, error: { code: 'PGRST205', message: "Could not find the table 'public.temporary_availability_blocks' in the schema cache" } };
    const { result } = renderHook(() => useScheduleTemporaryAvailability(['u1'], '2027-03-15', '2027-03-21'), { wrapper });
    await waitFor(() => expect(calls.log.length).toBeGreaterThan(0));
    expect(result.current).toEqual([]);
  });

  it('does not query when nobody is on the schedule', () => {
    renderHook(() => useScheduleTemporaryAvailability(['unassigned'], '2027-03-15', '2027-03-21'), { wrapper });
    expect(calls.log).toHaveLength(0);
  });

  it('recognises the missing-table errors from Postgres and PostgREST only', () => {
    expect(isMissingTableError({ code: '42P01' })).toBe(true);
    expect(isMissingTableError({ code: 'PGRST205' })).toBe(true);
    expect(isMissingTableError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
  });
});
