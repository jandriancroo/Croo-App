import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const salesByDate: Record<string, { net_sales?: number; living_projection?: number }> = {
  '2027-01-01': { living_projection: 1500 },
  '2026-12-25': { net_sales: 9999 },
  '2026-12-18': { net_sales: 1000 },
  '2026-12-11': { net_sales: 2000 },
  '2026-12-04': { net_sales: 3000 },
};

vi.mock('@/hooks/useStoreClosures', () => ({
  fetchStoreClosures: async () => ({
    oneOff: [],
    holidayKeys: ['christmas_day'],
    tableMissing: false,
  }),
}));
vi.mock('@/lib/ensureFutureWeekLiving', () => ({ ensureFutureWeekLiving: vi.fn(async () => undefined) }));

vi.mock('@/integrations/supabase/client', () => {
  const makeBuilder = (table: string) => {
    const b: any = {
      select: () => b,
      eq: () => b,
      or: () => b,
      neq: () => b,
      not: () => b,
      gte: () => b,
      lte: () => b,
      in: (_col: string, values: string[]) => {
        b._in = values;
        return b;
      },
      maybeSingle: async () => ({ data: null }),
      then: (resolve: any) => {
        if (table !== 'sales_cache') return Promise.resolve({ data: [] }).then(resolve);
        const dates: string[] = b._in || [];
        const data = dates
          .filter(date => salesByDate[date] != null)
          .map(date => ({ sale_date: date, ...salesByDate[date] }));
        return Promise.resolve({ data }).then(resolve);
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

afterEach(() => {
  cleanup();
});

const renderDialog = () =>
  render(
    <SalesProjectionDialog
      open
      onOpenChange={() => {}}
      locationId="hemet"
      dateStr="2027-01-08"
      todayStr="2026-12-26"
      currentValue={1875}
      currentSource="living"
      canEdit
      onSaveOverride={() => {}}
      onResetToProjection={() => {}}
    />,
  );

const historyDates = () =>
  screen.getAllByText(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/).map(el => el.textContent);

describe('SalesProjectionDialog shows marked closed days in same-weekday history', () => {
  it.each([
    ['desktop', 1280],
    ['mobile', 390],
  ] as const)('%s: Fri Jan 8 2027 lists Jan 1 Goal, Christmas Closed, plus open Fridays', async (_label, width) => {
    window.innerWidth = width;
    renderDialog();
    await waitFor(() => expect(screen.getByText('Jan 1, 2027')).toBeTruthy());
    expect(historyDates()).toEqual([
      'Jan 1, 2027',
      'Dec 25, 2026',
      'Dec 18, 2026',
      'Dec 11, 2026',
      'Dec 4, 2026',
    ]);

    const closedDate = screen.getByText('Dec 25, 2026');
    expect(closedDate.className).toContain('line-through');
    expect(screen.getByText('Closed')).toBeTruthy();
    expect(screen.getByText('Closed').className).toContain('line-through');
    expect(screen.queryByText('$9,999')).toBeNull();
    expect(document.querySelector('[data-goal-history="true"]')).toBeTruthy();
    expect(screen.getByText('$1,500')).toBeTruthy();

    const closedBox = screen.getByRole('checkbox', { name: 'Dec 25, 2026 closed' });
    expect(closedBox).toBeDisabled();
    expect(closedBox).not.toBeChecked();

    // avg(1500, 1000, 2000, 3000) = 1875; Christmas $9,999 is ignored.
    const averageRow = screen.getByText('4-week average').parentElement;
    expect(averageRow?.textContent).toContain('$1,875');
  });
});
