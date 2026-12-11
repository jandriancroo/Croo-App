import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// RC-122: mobile Day Insights follows the same rule as Week Insights (RC-118).
//  today + future = daily goal / projection + scheduled labor (never partial live sales / live punches)
//  past = actual sales + actual labor

const h = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>>,
  labor: [] as Array<{ labor_date: string; labor_hours: number; labor_cost: number }>,
  laborCalls: vi.fn(),
  liveSync: vi.fn(async () => 154.71),
  pay: { days: [] as Array<{ date: string; hours: number; cost: number }>, people: [] } as any,
}));

vi.mock('@/integrations/supabase/client', () => {
  const makeBuilder = () => {
    const f: { single: string | null } = { single: null };
    const b: any = {
      select: () => b,
      eq: (col: string, val: string) => { if (col === 'sale_date') f.single = val; return b; },
      in: () => b,
      maybeSingle: async () => ({ data: f.single && h.rows[f.single] ? { sale_date: f.single, ...h.rows[f.single] } : null, error: null }),
    };
    return b;
  };
  return { supabase: { from: () => makeBuilder(), rpc: vi.fn(async () => ({ error: null })), functions: { invoke: vi.fn() } } };
});
vi.mock('@/hooks/useWeekLaborCost', () => ({ useWeekLaborCost: () => ({ pay: h.pay }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ role: 'manager' }) }));
vi.mock('@/hooks/useTeamSalesVisibility', () => ({ useTeamSalesVisibility: () => ({ canSeeSales: true }) }));
vi.mock('@/hooks/useLaborGoals', () => ({
  useLaborGoals: () => ({ available: false, weekly: null, forDate: () => null, forDow: () => null }),
  laborGoalTone: () => 'neutral',
  dowFromDate: () => 0,
}));
vi.mock('@/hooks/useStoreLabor', () => ({
  fetchStoreLabor: async (_ids: string[], start: string) => {
    h.laborCalls(start);
    return { data: h.labor.filter(r => r.labor_date === start), error: null };
  },
}));
vi.mock('@/lib/ensureFutureWeekLiving', () => ({ ensureFutureWeekLiving: vi.fn(async () => undefined) }));
vi.mock('@/lib/pos/liveSales', () => ({ refreshLiveSalesForToday: h.liveSync }));
vi.mock('@/components/schedule/LaborGoalPopover', () => ({ LaborGoalPopover: ({ children }: any) => <>{children}</> }));
vi.mock('@/components/schedule/SalesProjectionDialog', () => ({ SalesProjectionDialog: () => null }));
vi.mock('@/components/ui/projection-tag', () => ({ ProjectionTag: () => null }));

import { DayInsightsBar } from './DayInsightsBar';

const TODAY = '2026-12-11';
const mount = (dateStr: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <DayInsightsBar
        locationId="loc-1"
        timezone="America/Los_Angeles"
        dateStr={dateStr}
        todayStr={TODAY}
        dayIndex={4}
        shifts={[]}
        weekShifts={[]}
        profiles={[]}
        canEdit
        weekStart="2026-12-07"
      />
    </QueryClientProvider>
  );
};
const open = () => fireEvent.click(screen.getByText('Day Insights'));
const tile = (label: string) => screen.getByText(label, { selector: 'p' }).parentElement as HTMLElement;
const goalButton = (date: string) => document.querySelector(`[data-sales-cell="${date}"]`) as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T19:00:00Z')); // Fri 11:00 AM PT
  h.rows = {};
  h.labor = [];
  h.laborCalls.mockReset();
  h.liveSync.mockClear();
  h.pay = { days: [], people: [] };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DayInsightsBar RC-122 (matches Week Insights)', () => {
  it("today uses today's Sales Goal and scheduled labor, ignoring partial live sales and live punches", async () => {
    // Jordan's Fri 12/11 numbers: $941 scheduled over 43.5h, goal $3,892, live sales $154.71,
    // live punches so far 4.1h / $89 (which showed 57.4%).
    h.pay = { days: [{ date: TODAY, hours: 43.5, cost: 941 }], people: [] };
    h.labor = [{ labor_date: TODAY, labor_hours: 4.1, labor_cost: 89 }];
    h.rows = { [TODAY]: { net_sales: 154.71, living_projection: 3892 } };
    render(mount(TODAY));
    open();
    await waitFor(() => expect(goalButton(TODAY)).toHaveTextContent('$3,892'));
    expect(tile('Hours')).toHaveTextContent('43.5h');
    expect(tile('Labor')).toHaveTextContent('$941');
    expect(tile('Labor %')).toHaveTextContent('24.2%'); // 941 / 3892, same as Week Insights
    expect(tile('$/LH')).toHaveTextContent('$89.47'); // 3892 / 43.5
    expect(screen.queryByText('57.4%')).not.toBeInTheDocument();
    expect(screen.queryByText('4.1h')).not.toBeInTheDocument();
    expect(screen.queryByText(/607/)).not.toBeInTheDocument();
    // no live POS refresh that could repaint today's number; no live labor read for today
    expect(h.liveSync).not.toHaveBeenCalled();
    expect(h.laborCalls).not.toHaveBeenCalled();
    expect(screen.getByText(/Planned/)).toBeInTheDocument();
  });

  it("today's manager override wins over the living goal", async () => {
    h.pay = { days: [{ date: TODAY, hours: 10, cost: 450 }], people: [] };
    h.rows = { [TODAY]: { net_sales: 22, living_projection: 4000, override_projection: 4500 } };
    render(mount(TODAY));
    open();
    await waitFor(() => expect(goalButton(TODAY)).toHaveTextContent('$4,500'));
    expect(tile('Labor %')).toHaveTextContent('10.0%'); // 450 / 4500
  });

  it('future days use the Sales Goal / override and scheduled labor', async () => {
    h.pay = { days: [{ date: '2026-12-12', hours: 40, cost: 800 }], people: [] };
    h.rows = { '2026-12-12': { net_sales: 999, living_projection: 5000, override_projection: 4000 } };
    render(mount('2026-12-12'));
    open();
    await waitFor(() => expect(goalButton('2026-12-12')).toHaveTextContent('$4,000'));
    expect(tile('Hours')).toHaveTextContent('40.0h');
    expect(tile('Labor %')).toHaveTextContent('20.0%'); // 800 / 4000
    expect(tile('$/LH')).toHaveTextContent('$100.00');
    expect(h.laborCalls).not.toHaveBeenCalled();
  });

  it('past days keep finalized actual sales and actual labor', async () => {
    h.pay = { days: [{ date: '2026-12-08', hours: 50, cost: 1200 }], people: [] };
    h.labor = [{ labor_date: '2026-12-08', labor_hours: 45, labor_cost: 1000 }];
    h.rows = { '2026-12-08': { net_sales: 5000, living_projection: 4200 } };
    render(mount('2026-12-08'));
    open();
    await waitFor(() => expect(goalButton('2026-12-08')).toHaveTextContent('$5,000'));
    await waitFor(() => expect(tile('Hours')).toHaveTextContent('45.0h'));
    expect(tile('Labor')).toHaveTextContent('$1,000');
    expect(tile('Labor %')).toHaveTextContent('20.0%'); // 1000 / 5000
    expect(tile('Hours')).toHaveTextContent('Sched 50.0h'); // scheduled comparison stays on past days
    expect(screen.getByText(/Actual/)).toBeInTheDocument();
  });

  it('past day with no server labor row falls back to scheduled labor, like Week Insights', async () => {
    h.pay = { days: [{ date: '2026-12-09', hours: 30, cost: 600 }], people: [] };
    h.labor = [];
    h.rows = { '2026-12-09': { net_sales: 3000 } };
    render(mount('2026-12-09'));
    open();
    await waitFor(() => expect(goalButton('2026-12-09')).toHaveTextContent('$3,000'));
    await waitFor(() => expect(h.laborCalls).toHaveBeenCalled());
    expect(tile('Hours')).toHaveTextContent('30.0h');
    expect(tile('Labor %')).toHaveTextContent('20.0%');
  });
});
