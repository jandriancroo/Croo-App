import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const inCalls: string[][] = [];
vi.mock('@/integrations/supabase/client', () => {
  const b: any = {
    select: () => b, eq: () => b, or: () => b, neq: () => b, not: () => b, gte: () => b, lte: () => b,
    in: (_col: string, values: string[]) => { inCalls.push(values); return b; },
    maybeSingle: async () => ({ data: null }),
    then: (r: any) => Promise.resolve({ data: [] }).then(r),
  };
  return { supabase: { from: () => b } };
});
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ role: 'manager' }) }));
vi.mock('@/components/ui/projection-tag', () => ({ ProjectionTag: () => null }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/New_York' }) }));

import { SalesProjectionDialog } from './SalesProjectionDialog';

afterEach(() => { cleanup(); inCalls.length = 0; });

const renderDialog = (dateStr: string, todayStr: string) =>
  render(
    <SalesProjectionDialog
      open
      onOpenChange={() => {}}
      locationId="loc-1"
      dateStr={dateStr}
      todayStr={todayStr}
      currentValue={4000}
      currentSource="living"
      canEdit
      onSaveOverride={() => {}}
      onResetToProjection={() => {}}
    />,
  );

const historyRows = () =>
  screen.getAllByText(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/).map(el => el.textContent);

describe('SalesProjectionDialog same-weekday history uses 4 fully closed days', () => {
  it('Thu Dec 24 viewed Wed Dec 16 lists Dec 17 (Goal), Dec 10, Dec 3, Nov 26', async () => {
    renderDialog('2026-12-24', '2026-12-16');
    await waitFor(() => expect(screen.getByText('Dec 17, 2026')).toBeTruthy());
    expect(historyRows()).toEqual(['Dec 17, 2026', 'Dec 10, 2026', 'Dec 3, 2026', 'Nov 26, 2026']);
    expect(document.querySelector('[data-goal-history="true"]')).toBeTruthy();
    expect(screen.queryByText('Nov 19, 2026')).toBeNull();
    // The sales query asks for exactly those days plus last year (-364).
    expect(inCalls[0]).toEqual(['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26', '2025-12-25']);
  });

  it('Thu Dec 17 viewed Fri Dec 18 (past day) lists Dec 10, Dec 3, Nov 26, Nov 19', async () => {
    renderDialog('2026-12-17', '2026-12-18');
    await waitFor(() => expect(screen.getByText('Dec 10, 2026')).toBeTruthy());
    expect(historyRows()).toEqual(['Dec 10, 2026', 'Dec 3, 2026', 'Nov 26, 2026', 'Nov 19, 2026']);
  });

  it('today (Thu Dec 17 viewed Thu Dec 17) excludes today', async () => {
    renderDialog('2026-12-17', '2026-12-17');
    await waitFor(() => expect(screen.getByText('Dec 10, 2026')).toBeTruthy());
    expect(historyRows()).toEqual(['Dec 10, 2026', 'Dec 3, 2026', 'Nov 26, 2026', 'Nov 19, 2026']);
  });
});
