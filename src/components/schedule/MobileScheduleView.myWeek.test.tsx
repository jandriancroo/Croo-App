import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const roleState = { canEditSchedule: false };

vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: () => ({ isAdmin: roleState.canEditSchedule, isManager: false, canEditSchedule: roleState.canEditSchedule, role: roleState.canEditSchedule ? 'manager' : 'team_member' }),
}));
vi.mock('@/hooks/useTeamScheduleVisibility', () => ({
  useTeamScheduleVisibility: () => ({ canSeeFullSchedule: true, loading: false }),
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'loc-1', name: 'Sewell' } }), useOptionalLocation: () => ({ currentLocation: { id: 'loc-1', name: 'Sewell' } }) }));
vi.mock('@/hooks/useStoreClosures', () => ({ useStoreClosures: () => ({ closures: { oneOff: [], holidayKeys: [] } }) }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles', closeTime: null }) }));
vi.mock('@/hooks/useLocationStations', () => ({ useLocationStations: () => ({ stations: [] }) }));
vi.mock('@/hooks/useToastShifts', () => ({ useToastShifts: () => ({ data: [] }) }));
vi.mock('@/hooks/useToastFreshness', () => ({ useToastFreshness: () => ({ isDelayed: false, lastLabel: null }) }));
vi.mock('@/lib/punchEditGuard', () => ({ invalidatePunchViews: () => {}, usePunchViewsRefresh: () => {} }));
vi.mock('@/integrations/supabase/client', () => {
  const chain: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'then') return (resolve: any) => resolve({ data: [], error: null });
      return () => chain;
    },
  });
  return { supabase: chain };
});
vi.mock('./QuickPunchDialog', () => ({ QuickPunchDialog: () => null }));
vi.mock('./ShiftOfferDialog', () => ({
  ShiftOfferDialog: ({ open, shift }: any) => (open ? <div data-testid="offer-dialog">{shift?.id}</div> : null),
}));

import { MobileScheduleView } from './MobileScheduleView';
import { formatMyWeekRange } from './MobileMyWeekList';

// Week Mon Dec 14 – Sun Dec 20, 2026. "Today" pinned to Wed Dec 16, 2026 noon PT.
const WEEK = new Date(2026, 11, 14);
const shift = (id: string, user_id: string, shift_date: string, start_time: string, end_time: string, position = 'Line') => ({
  id, user_id, shift_date, start_time, end_time, day_of_week: 0,
  template_id: 't', template: { position, color: '#2a8399' },
});
const SHIFTS = [
  shift('s-mon', 'me', '2026-12-14', '09:00:00', '16:00:00', 'Line Lead'),
  shift('s-wed', 'me', '2026-12-16', '10:00:00', '17:00:00'),
  shift('s-thu', 'me', '2026-12-17', '11:00:00', '18:00:00'),
  shift('s-sat', 'me', '2026-12-19', '09:00:00', '16:30:00', 'Line Lead'),
  shift('s-sun', 'me', '2026-12-20', '10:00:00', '16:00:00'),
  shift('s-other', 'other', '2026-12-15', '08:00:00', '16:00:00'),
  shift('s-other2', 'other', '2026-12-16', '08:00:00', '12:00:00'),
];
const PROFILES = [
  { id: 'me', full_name: 'Jordan A', profile_photo_url: null },
  { id: 'other', full_name: 'Maya Alvarez', profile_photo_url: null },
];

function renderView(props: Partial<React.ComponentProps<typeof MobileScheduleView>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onWeekChange = vi.fn();
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MobileScheduleView
          currentWeekStart={WEEK}
          shifts={SHIFTS as any}
          events={[]}
          profiles={PROFILES}
          isPublished
          onWeekChange={onWeekChange}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, onWeekChange };
}

const toggle = () => screen.getByTestId('date-navigator-label-toggle');

beforeEach(() => {
  roleState.canEditSchedule = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T20:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('formatMyWeekRange', () => {
  it('formats same-month and cross-month weeks', () => {
    expect(formatMyWeekRange(new Date(2026, 11, 14))).toBe('Dec 14–20');
    expect(formatMyWeekRange(new Date(2026, 11, 28))).toBe('Dec 28 – Jan 3');
  });
});

describe('mobile Schedule My Week (team member)', () => {
  it('cycles Day <-> My Week from the center label with a plain down chevron and no menu', () => {
    renderView();
    expect(screen.queryByTestId('mobile-my-week')).toBeNull();
    const btn = toggle();
    expect(btn.tagName).toBe('BUTTON');
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn).toHaveAttribute('aria-label');
    expect(btn.querySelectorAll('svg.lucide-chevron-down')).toHaveLength(1);
    expect(btn.className).not.toMatch(/bg-(?!transparent)/);
    expect(btn).not.toHaveAttribute('aria-haspopup');

    fireEvent.click(btn);
    expect(screen.getByTestId('mobile-my-week')).toBeInTheDocument();
    expect(toggle()).toHaveTextContent('My Week · Dec 14–20');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(toggle());
    expect(screen.queryByTestId('mobile-my-week')).toBeNull();
  });

  it('lists Mon–Sun with own shifts, quiet Off rows, TODAY, summary and relative week badge', () => {
    renderView();
    fireEvent.click(toggle());
    const list = screen.getByTestId('mobile-my-week');
    expect(within(list).getByTestId('mobile-my-week-summary')).toHaveTextContent('5 shifts · 34.5 hrs');
    const cards = within(list).getAllByTestId('mobile-my-week-shift');
    expect(cards.map(c => c.getAttribute('data-date'))).toEqual(['2026-12-14', '2026-12-16', '2026-12-17', '2026-12-19', '2026-12-20']);
    const offs = within(list).getAllByTestId('mobile-my-week-off');
    expect(offs.map(o => o.getAttribute('data-date'))).toEqual(['2026-12-15', '2026-12-18']);
    expect(offs[0]).toHaveTextContent('Tue · Dec 15');
    expect(offs[0]).toHaveTextContent('Off');
    expect(cards[1]).toHaveTextContent('Wed · Dec 16');
    expect(cards[1]).toHaveTextContent('Today');
    expect(cards[0]).toHaveTextContent('9:00 AM - 4:00 PM');
    expect(cards[0]).toHaveTextContent('Line Lead');
    expect(cards[3]).toHaveTextContent('7.5h');
    expect(screen.getByText('Current Week')).toBeInTheDocument();
  });

  it('shows only the logged-in user\'s shifts', () => {
    renderView();
    fireEvent.click(toggle());
    expect(screen.queryByText('Maya Alvarez')).toBeNull();
    expect(screen.getByTestId('mobile-my-week').querySelector('[data-date="2026-12-15"]')).toHaveAttribute('data-testid', 'mobile-my-week-off');
  });

  it('hides unpublished shifts from non-managers', () => {
    renderView({ isPublished: false });
    fireEvent.click(toggle());
    expect(screen.queryAllByTestId('mobile-my-week-shift')).toHaveLength(0);
    expect(screen.getByTestId('mobile-my-week-summary')).toHaveTextContent('0 shifts · 0.0 hrs');
    expect(screen.getAllByTestId('mobile-my-week-off')).toHaveLength(7);
  });

  it('shows Offer Up on own shifts and opens the existing offer dialog', () => {
    renderView();
    fireEvent.click(toggle());
    const buttons = screen.getAllByRole('button', { name: 'Offer Up' });
    expect(buttons).toHaveLength(5);
    fireEvent.click(buttons[0]);
    expect(screen.getByTestId('offer-dialog')).toHaveTextContent('s-mon');
  });

  it('steps prev/next by 7 days in My Week and shows the next-week badge', () => {
    const { onWeekChange, rerender } = renderView();
    fireEvent.click(toggle());
    const nav = toggle().closest('div')!.parentElement!;
    const buttons = within(nav).getAllByRole('button').filter(b => b !== toggle());
    fireEvent.click(buttons[1]);
    expect(onWeekChange).toHaveBeenCalledTimes(1);
    const next = onWeekChange.mock.calls[0][0] as Date;
    expect(next.getFullYear()).toBe(2026);
    expect(next.getMonth()).toBe(11);
    expect(next.getDate()).toBe(21);
    fireEvent.click(buttons[0]);
    const prev = onWeekChange.mock.calls[1][0] as Date;
    expect(prev.getDate()).toBe(7);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MobileScheduleView currentWeekStart={next} shifts={[]} events={[]} profiles={PROFILES} isPublished onWeekChange={onWeekChange} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('mobile-my-week')).toBeInTheDocument();
    expect(toggle()).toHaveTextContent('My Week · Dec 21–27');
    expect(screen.getByText('Next Week')).toBeInTheDocument();
  });
});

describe('mobile Schedule My Week (manager)', () => {
  it('manager card label cycles to My Week with own shifts only and the week badge', () => {
    roleState.canEditSchedule = true;
    renderView({ isPublished: false });
    expect(toggle()).toHaveTextContent(/December/);
    fireEvent.click(toggle());
    expect(toggle()).toHaveTextContent('My Week · Dec 14–20');
    expect(screen.getByTestId('mobile-my-week-badge')).toHaveTextContent('Current Week');
    // Managers see their own drafts too (same as Day view), never teammates' shifts.
    expect(screen.getAllByTestId('mobile-my-week-shift')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Offer Up' })).toBeNull();
  });
});
