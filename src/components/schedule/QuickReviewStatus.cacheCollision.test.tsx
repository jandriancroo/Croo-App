import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Dec 15 2026 blank-screen bug: useScheduleData caches ['profile-name', <schedule status changer>] as the
// profile ROW { full_name }, while the quick-review card reads ['profile-name', reviewed_by] expecting a
// string. When the approver is the person who last posted/updated the schedule (Hemet this week: Aubrey),
// the card got the object and shortReviewerName threw "(e ?? \"\").trim is not a function".
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: true }) };
});
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'hemet', name: 'Hemet' } }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: undefined }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({
      maybeSingle: async () => ({ data: { full_name: 'Aubrey Andrian' } }),
      single: async () => ({ data: { full_name: 'Aubrey Andrian', timezone: 'America/Los_Angeles' }, error: null }),
    }) }) }),
  },
}));

import { EmployeeRow } from './EmployeeRow';
import { shortReviewerName } from './QuickReviewStatus';

const AUBREY = '4e500636-3449-4c81-adc0-20a3d0b2fe13';
const profile = { id: 'b68ef8c7-aba1-46b6-936e-13f4b9c46650', full_name: 'Desiree Ramos', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };
// Desiree Ramos, Hemet, Fri 2026-12-18, approved by Aubrey.
const desiree = { id: 'de548660-d050-467a-befc-285841c468ce', user_id: profile.id, request_type: 'unpaid', status: 'approved', time_scope: 'full_day', start_date: '2026-12-18', end_date: '2026-12-18', start_time: null, end_time: null, notes: 'Pain management appointment ', reviewed_by: AUBREY, reviewed_at: '2026-12-02T17:18:26.895+00:00' };

class Boundary extends React.Component<{ onError: (e: Error) => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { this.props.onError(e); }
  render() { return this.state.failed ? <div>crashed</div> : this.props.children; }
}

afterEach(cleanup);
beforeEach(() => { h.rpc.mockResolvedValue({ data: [], error: null }); });

describe('time-off card when the reviewer name is cached as a profile row', () => {
  it('opens the approved card and shows "Approved by Aubrey A" instead of crashing', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // What useScheduleData stores under ['profile-name', lastStatusChangedBy] (staleTime Infinity).
    qc.setQueryData(['profile-name', AUBREY], { full_name: 'Aubrey Andrian' });
    const errors: Error[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<Boundary onError={(e) => errors.push(e)}>{renderRowTree(qc)}</Boundary>);
    const cell = container.querySelector('[data-timeoff-box]') as HTMLElement;
    expect(cell).not.toBeNull();
    fireEvent.click(cell);
    await waitFor(() => expect(document.querySelector('[data-quick-review-pill]')?.textContent).toBe('Approved'));
    await waitFor(() => expect(document.querySelector('[data-quick-review-byline]')?.textContent).toBe('Approved by Aubrey A · Dec 2'));
    spy.mockRestore();
    expect(errors.map((e) => e.message)).toEqual([]);
    expect(screen.queryByText('crashed')).toBeNull();
  });

  it('shortReviewerName tolerates non-string input', () => {
    expect(shortReviewerName({ full_name: 'Aubrey Andrian' } as unknown as string)).toBe('Aubrey A');
    expect(shortReviewerName(42 as unknown as string)).toBeNull();
    expect(shortReviewerName('Jaysen Robertson')).toBe('Jaysen R');
  });
});

function renderRowTree(qc: QueryClient) {
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter><DndContext><SortableContext items={[profile.id]}>
        <EmployeeRow profile={profile as any} shifts={[]} templates={[] as any} availabilityRequests={[desiree] as any}
          currentWeekStart={new Date('2026-12-14T12:00:00')} isEditable onUpdate={() => {}} onSmartTap={() => {}} onNewShift={() => {}} />
      </SortableContext></DndContext></MemoryRouter>
    </QueryClientProvider>
  );
}
