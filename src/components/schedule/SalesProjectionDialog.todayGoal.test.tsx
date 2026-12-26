import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const rowsByDate: Record<string, Record<string, unknown>> = {
  '2026-12-26': { sale_date: '2026-12-26', net_sales: 8888, living_projection: 3500 },
  '2026-12-19': { sale_date: '2026-12-19', net_sales: 1000 },
  '2026-12-12': { sale_date: '2026-12-12', net_sales: 2000 },
  '2026-12-05': { sale_date: '2026-12-05', net_sales: 3000 },
};

vi.mock('@/lib/ensureFutureWeekLiving', () => ({ ensureFutureWeekLiving: vi.fn(async () => undefined) }));
vi.mock('@/hooks/useStoreClosures', () => ({
  fetchStoreClosures: async () => ({ oneOff: [], holidayKeys: [], tableMissing: false }),
}));
vi.mock('@/integrations/supabase/client', () => {
  const makeBuilder = (table: string) => {
    const b: any = {
      select: () => b, eq: () => b, or: () => b, neq: () => b, not: () => b, gte: () => b, lte: () => b,
      in: (_col: string, values: string[]) => { b._in = values; return b; },
      maybeSingle: async () => ({ data: null }),
      then: (resolve: any) => {
        if (table !== 'sales_cache') return Promise.resolve({ data: [] }).then(resolve);
        const dates: string[] = b._in || [];
        return Promise.resolve({ data: dates.map(date => rowsByDate[date]).filter(Boolean) }).then(resolve);
      },
    };
    return b;
  };
  return { supabase: { from: (table: string) => makeBuilder(table) } };
});
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ role: 'manager' }) }));
vi.mock('@/components/ui/projection-tag', () => ({ ProjectionTag: () => null }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));

import { SalesProjectionDialog } from './SalesProjectionDialog';

afterEach(() => { cleanup(); });

const renderDialog = (todayStr: string, dateStr: string) =>
  render(
    <SalesProjectionDialog
      open
      onOpenChange={() => {}}
      locationId="loc-1"
      dateStr={dateStr}
      todayStr={todayStr}
      currentValue={2375}
      currentSource="living"
      canEdit
      onSaveOverride={() => {}}
      onResetToProjection={() => {}}
    />,
  );

describe('SalesProjectionDialog never uses today\'s partial sales', () => {
  it('later Saturday uses today\'s saved projection, labeled Goal, not today\'s partial sales', async () => {
    renderDialog('2026-12-26', '2027-01-02');
    await waitFor(() => expect(screen.getByText('Dec 26, 2026')).toBeTruthy());
    expect(document.querySelector('[data-goal-history="true"]')).toBeTruthy();
    expect(screen.getByText('$3,500')).toBeTruthy();
    expect(screen.queryByText('$8,888')).toBeNull();
    // avg(3500, 1000, 2000, 3000) = 2375
    expect(screen.getByText('4-week average').parentElement?.textContent).toContain('$2,375');
  });

  it('later Saturday does not fall back to today\'s partial sales when today has no projection', async () => {
    rowsByDate['2026-12-26'] = { sale_date: '2026-12-26', net_sales: 8888 };
    renderDialog('2026-12-26', '2027-01-02');
    await waitFor(() => expect(screen.getByText('Dec 26, 2026')).toBeTruthy());
    expect(document.querySelector('[data-goal-history="true"]')).toBeTruthy();
    expect(screen.getByText('no goal')).toBeTruthy();
    expect(screen.queryByText('$8,888')).toBeNull();
    // avg(1000, 2000, 3000) = 2000; today is excluded
    expect(screen.getByText('3-week average').parentElement?.textContent).toContain('$2,000');
    rowsByDate['2026-12-26'] = { sale_date: '2026-12-26', net_sales: 8888, living_projection: 3500 };
  });

  it('after the store-local day finishes, that Saturday uses actual sales', async () => {
    renderDialog('2026-12-27', '2027-01-02');
    await waitFor(() => expect(screen.getByText('Dec 26, 2026')).toBeTruthy());
    expect(document.querySelector('[data-goal-history="true"]')).toBeNull();
    expect(screen.getByText('$8,888')).toBeTruthy();
    expect(screen.queryByText('$3,500')).toBeNull();
  });
});
