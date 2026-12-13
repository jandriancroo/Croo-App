/* eslint-disable @typescript-eslint/no-explicit-any -- supabase query-builder stand-in */
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const chain: any = new Proxy(() => chain, {
  get: (_t, k) => (k === 'then' ? (res: (v: unknown) => void) => res({ data: [], error: null })
    : k === 'maybeSingle' || k === 'single' ? () => Promise.resolve({ data: null, error: null }) : () => chain),
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: (...a: unknown[]) => rpc(...a), from: () => chain,
  functions: { invoke: async () => ({ data: null, error: { message: 'off' } }) },
} }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ wageMode: 'full', role: 'manager', canViewAllWages: true, isManager: true }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'loc', name: 'Store' } }) }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));
vi.mock('@/hooks/useLocationStations', () => ({ useLocationStations: () => ({ stations: [] }) }));
vi.mock('@/hooks/useScheduleLaborRules', () => ({ useScheduleLaborRules: () => ({ data: null }) }));
vi.mock('@/hooks/useLaborGoals', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useLaborGoals')>();
  return { ...orig, useLaborGoals: () => ({ forDate: () => null, weekly: null, loading: false }) };
});

import { MobileDayPreviewSheet } from './MobileDayPreviewSheet';
import { DayBreakdownDialog } from './DayBreakdownDialog';

const D = '2026-12-14';
// Viewer = mgr (manager). tm = team member (visible). peer = another manager, adm = admin (both hidden).
const REAL: Record<string, number> = { mgr: 22, tm: 20, peer: 26, adm: 41 };
const VISIBLE = ['mgr', 'tm'];
const shifts = ['mgr', 'tm', 'peer', 'adm'].map((u) => ({ id: 's-' + u, schedule_id: 'sch', user_id: u, shift_date: D, start_time: '09:00', end_time: '17:00' }));
const profiles = [
  { id: 'mgr', full_name: 'Max Manager', hourly_wage: 22 }, { id: 'tm', full_name: 'Tom Team', hourly_wage: 20 },
  { id: 'peer', full_name: 'Pat Peer', hourly_wage: undefined }, { id: 'adm', full_name: 'Ada Admin', hourly_wage: undefined },
];
const HIDDEN_DOLLARS = 8 * 26 + 8 * 41; // 536, from the server, never per person
const TOTAL = 8 * 22 + 8 * 20 + HIDDEN_DOLLARS; // 872 = the real day cost

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async (fn: string, args: any) => {
    if (fn === 'get_visible_wages_batch') {
      return { data: args.p_user_ids.map((u: string) => ({ user_id: u, can_view: VISIBLE.includes(u), hourly_wage: VISIBLE.includes(u) ? REAL[u] : null })), error: null };
    }
    if (fn === 'get_schedule_hidden_labor') return { data: [{ labor_date: D, hidden_hours: 16, hidden_dollars: HIDDEN_DOLLARS }], error: null };
    if (fn === 'get_salary_labor') return { data: [], error: null };
    return { data: null, error: null };
  });
});
afterEach(cleanup);

const rowFor = (name: string) => {
  const el = screen.getAllByText(name).map((n) => n.closest('div.flex.items-center') as HTMLElement).find(Boolean)!;
  return el.parentElement?.closest('div.flex.items-center') as HTMLElement ?? el;
};

describe('mobile day sheet: per-person $ follow the wage ladder, Labor total stays real', () => {
  it('own + lower-rank rows show $; same-rank + higher rows show hours only; total = real cost', async () => {
    wrap(<MobileDayPreviewSheet open onOpenChange={() => {}} date={new Date(D + 'T12:00:00')} scheduleId="sch" shifts={shifts} profiles={profiles} />);
    await waitFor(() => expect(screen.getAllByText('$' + TOTAL).length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByTestId('person-pay')).toHaveLength(2));
    expect(screen.getAllByTestId('person-pay').map((n) => n.textContent)).toEqual(expect.arrayContaining(['$176', '$160']));
    for (const name of ['Pat Peer', 'Ada Admin']) {
      const row = rowFor(name);
      expect(row.textContent).toContain('8.0h');
      expect(row.textContent).not.toMatch(/\$|wage missing/i);
      expect(within(row).queryByTestId('person-pay')).toBeNull();
    }
    expect(screen.queryByText('$120')).toBeNull(); // 8h x $15 placeholder never appears
  });
});

describe('day breakdown dialog: per-person $ follow the wage ladder', () => {
  it('own + lower-rank rows show $ and rate; hidden rows show hours only (no $, no $15, no "wage missing")', async () => {
    wrap(<DayBreakdownDialog open onOpenChange={() => {}} date={new Date(D + 'T12:00:00')} scheduleId="sch" shifts={shifts} profiles={profiles} />);
    await waitFor(() => expect(screen.getAllByTestId('person-pay')).toHaveLength(2));
    expect(screen.getAllByTestId('person-pay').map((n) => n.textContent).sort()).toEqual(['$160.00', '$176.00']);
    expect(screen.getByText(/8\.00 hrs × \$22\.00\/hr/)).toBeInTheDocument();
    expect(screen.getByText(/8\.00 hrs × \$20\.00\/hr/)).toBeInTheDocument();
    for (const name of ['Pat Peer', 'Ada Admin']) {
      const rows = screen.getAllByText(name).map((n) => n.closest('div.flex.items-center.justify-between') as HTMLElement | null)
        .filter((r): r is HTMLElement => !!r && /hrs/.test(r.textContent || ''));
      expect(rows.length).toBeGreaterThan(0);
      const row = rows[0];
      expect(row.textContent).toContain('8.00 hrs');
      expect(row.textContent).not.toMatch(/\$|\/hr|wage missing/i);
    }
    expect(screen.queryByText(/\$15\.00/)).toBeNull();
  });
});
