import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// RC-118: Week Insights sales row.
//  1) Today (and future) = the daily goal / projection, never partial live sales ($22 at 11 AM).
//  2) Switching weeks ignores a late response from the previous week.

type Row = Record<string, unknown> & { sale_date: string };
const h = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>>,
  gate: null as null | { date: string; promise: Promise<void> },
  liveSync: vi.fn(),
  pay: { days: [{ date: '2026-12-11', hours: 10, cost: 100 }], people: [] } as any,
}));

vi.mock('@/integrations/supabase/client', () => {
  const makeBuilder = () => {
    const f: { dates: string[] | null; single: string | null } = { dates: null, single: null };
    const b: any = {
      select: () => b,
      eq: (col: string, val: string) => { if (col === 'sale_date') f.single = val; return b; },
      in: (col: string, vals: string[]) => { if (col === 'sale_date') f.dates = vals; return b; },
      maybeSingle: async () => ({ data: f.single && h.rows[f.single] ? { sale_date: f.single, ...h.rows[f.single] } : null }),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        (async () => {
          const dates = f.dates ?? [];
          if (h.gate && dates.includes(h.gate.date)) await h.gate.promise;
          return { data: dates.filter(d => h.rows[d]).map(d => ({ sale_date: d, ...h.rows[d] })) as Row[] };
        })().then(resolve, reject),
    };
    return b;
  };
  return { supabase: { from: () => makeBuilder(), rpc: vi.fn(async () => ({ error: null })), functions: { invoke: vi.fn() } } };
});
vi.mock('@/hooks/useWeekLaborCost', () => ({
  useWeekLaborCost: () => ({ pay: h.pay }),
}));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ canViewAllWages: true, wageMode: 'real', role: 'manager' }) }));
vi.mock('@/hooks/useTeamSalesVisibility', () => ({ useTeamSalesVisibility: () => ({ canSeeSales: true }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'loc-1' } }) }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));
vi.mock('@/hooks/useLaborGoals', () => ({
  useLaborGoals: () => ({ available: false, weekly: null, forDow: () => null }),
  laborGoalTone: () => 'neutral',
  dowFromDate: () => 0,
}));
vi.mock('@/hooks/useStoreLabor', () => ({ fetchStoreLabor: async () => ({ data: [], error: null }) }));
vi.mock('@/lib/ensureFutureWeekLiving', () => ({ ensureFutureWeekLiving: vi.fn(async () => undefined) }));
vi.mock('@/lib/pos/liveSales', () => ({ refreshLiveSalesForToday: h.liveSync }));
vi.mock('@/components/schedule/LaborGoalPopover', () => ({ LaborGoalPopover: ({ children }: any) => <>{children}</> }));
vi.mock('@/components/schedule/SalesProjectionDialog', () => ({ SalesProjectionDialog: () => null }));
vi.mock('@/components/ui/projection-tag', () => ({ ProjectionTag: () => null }));

import { LaborTotals } from './LaborTotals';
import { TooltipProvider } from '@/components/ui/tooltip';

const cell = (date: string) => document.querySelector(`[data-sales-cell="${date}"]`) as HTMLElement | null;
const mount = (weekStart: Date) => (
  <TooltipProvider>
    <LaborTotals shifts={[]} profiles={[]} currentWeekStart={weekStart} isEditable />
  </TooltipProvider>
);
const openInsights = () => fireEvent.click(screen.getByText('Week Insights'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T19:00:00Z')); // Fri 11:00 AM PT
  h.rows = {};
  h.gate = null;
  h.liveSync.mockReset();
  h.pay = { days: [{ date: '2026-12-11', hours: 10, cost: 100 }], people: [] };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LaborTotals RC-118', () => {
  it("today's column shows the daily goal, not partial live sales; past days keep actuals", async () => {
    h.rows = {
      '2026-12-08': { net_sales: 2579 },
      // today: the sync wrote $22 partial live sales next to the real goal
      '2026-12-11': { net_sales: 22, living_projection: 4000, initial_projection: 3800, override_projection: null },
      '2026-12-12': { initial_projection: 5000, living_projection: 5023, override_projection: null },
    };
    render(mount(new Date(2026, 11, 7)));
    openInsights();
    await waitFor(() => expect(cell('2026-12-11')).toHaveTextContent('$4000'));
    expect(cell('2026-12-11')).not.toHaveTextContent('$22');
    expect(cell('2026-12-08')).toHaveTextContent('$2579'); // past = actual
    expect(cell('2026-12-12')).toHaveTextContent('$5023'); // future = projection
    // labor % for today is wages / goal (100 / 4000 = 2.5%), not wages / $22
    expect(screen.queryByText(/4[,]?5\d\d%/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/2\.5%/).length).toBeGreaterThan(0);
    // the screen no longer triggers a live sync that could repaint today's goal
    expect(h.liveSync).not.toHaveBeenCalled();
  });

  it("today's SALES, LABOR %, $/LH and the weekly Sales total all use the goal, never partial live sales", async () => {
    // Jordan's Fri 12/11 screenshot: $941 scheduled over 43.5h, goal $3,892, live sales only $154.71
    h.pay = { days: [{ date: '2026-12-11', hours: 43.5, cost: 941 }], people: [] };
    h.rows = { '2026-12-11': { net_sales: 154.71, living_projection: 3892 } };
    render(mount(new Date(2026, 11, 7)));
    openInsights();
    await waitFor(() => expect(cell('2026-12-11')).toHaveTextContent('$3892'));
    expect(screen.getAllByText('24.2%').length).toBeGreaterThan(0); // 941 / 3892
    expect(screen.getAllByText('$89.47').length).toBeGreaterThan(0); // 3892 / 43.5 (day + week)
    expect(screen.queryByText(/607/)).not.toBeInTheDocument(); // 941 / 154.71
    expect(screen.queryByText('$3.56')).not.toBeInTheDocument();
    // weekly Sales total = today's goal only (no other days seeded), not $154.71
    expect(screen.getByText('$3892', { selector: 'span.text-sm.font-bold.text-slate-100' })).toBeInTheDocument();
  });

  it("today's manager override wins over living", async () => {
    h.rows = { '2026-12-11': { net_sales: 22, living_projection: 4000, override_projection: 4500 } };
    render(mount(new Date(2026, 11, 7)));
    openInsights();
    await waitFor(() => expect(cell('2026-12-11')).toHaveTextContent('$4500'));
  });

  it('a late response from the previous week never paints over the new week', async () => {
    h.rows = {
      '2026-12-08': { net_sales: 2579 },
      '2026-12-11': { net_sales: 22, living_projection: 4000 },
      '2026-12-18': { living_projection: 4074 },
    };
    let release!: () => void;
    h.gate = { date: '2026-12-08', promise: new Promise<void>(r => { release = r; }) };

    const view = render(mount(new Date(2026, 11, 7)));
    openInsights();
    // user switches to next week while this week's slow load is still pending
    view.rerender(mount(new Date(2026, 11, 14)));
    await waitFor(() => expect(cell('2026-12-18')).toHaveTextContent('$4074'));

    await act(async () => {
      release(); // the stale Dec 7-13 response finally lands
      await Promise.resolve();
      await new Promise(r => setTimeout(r, 0));
    });
    expect(cell('2026-12-18')).toHaveTextContent('$4074');
    expect(cell('2026-12-18')).not.toHaveTextContent('$22');
    expect(screen.queryByText('$4000')).not.toBeInTheDocument();
    expect(screen.queryByText('$2579')).not.toBeInTheDocument();
  });
});
