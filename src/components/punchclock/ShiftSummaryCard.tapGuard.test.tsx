import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/integrations/supabase/client', () => {
  const chain: any = {};
  for (const m of ['from', 'select', 'eq', 'or', 'gte', 'order']) chain[m] = () => chain;
  chain.then = (res: any) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: chain };
});

import { ShiftSummaryCard } from './ShiftSummaryCard';

const base = {
  user: { id: 'u1', full_name: 'Test Worker', profile_photo_url: null },
  todayShift: null,
  breakStatus: null,
  locationId: 'loc1',
  timezone: 'America/Los_Angeles', restBreakMinutes: 10, // store with a 10-minute rest rule (the pre-change tiles)
  onBack: () => {},
  canClockIn: true,
  isDayMode: true,
};

function renderCard(props: Record<string, any>) {
  const handlers = { onClockIn: vi.fn(), onBreak: vi.fn(), onClockOut: vi.fn(), onEndBreak: vi.fn() };
  render(<ShiftSummaryCard {...(base as any)} {...handlers} {...props} />);
  return handlers;
}
const btn = (name: RegExp) => screen.getByRole('button', { name });

describe('ShiftSummaryCard tap guard (isSaving)', () => {
  it('not saving: Clock In works exactly as before', () => {
    const h = renderCard({ isClockedIn: false, isOnBreak: false, lastPunch: null });
    fireEvent.click(btn(/clock in/i));
    expect(h.onClockIn).toHaveBeenCalledTimes(1);
  });

  it('saving: Clock In is disabled and a tap does nothing', () => {
    const h = renderCard({ isClockedIn: false, isOnBreak: false, lastPunch: null, isSaving: true });
    expect(btn(/clock in/i)).toBeDisabled();
    fireEvent.click(btn(/clock in/i));
    expect(h.onClockIn).not.toHaveBeenCalled();
  });

  it('clocked in: both break buttons and End Shift work when not saving and are disabled while saving', () => {
    const lp = { punch_type: 'clock_in', punch_time: new Date().toISOString() };
    const h = renderCard({ isClockedIn: true, isOnBreak: false, lastPunch: lp });
    fireEvent.click(btn(/30m meal/i));
    fireEvent.click(btn(/10m rest/i));
    fireEvent.click(btn(/end shift/i));
    expect(h.onBreak).toHaveBeenNthCalledWith(1, 'break_start', 30, 'unpaid');
    expect(h.onBreak).toHaveBeenNthCalledWith(2, 'break_start', 10, 'paid');
    expect(h.onClockOut).toHaveBeenCalledTimes(1);
  });

  it('clocked in + saving: all three are disabled', () => {
    const lp = { punch_type: 'clock_in', punch_time: new Date().toISOString() };
    renderCard({ isClockedIn: true, isOnBreak: false, lastPunch: lp, isSaving: true });
    expect(btn(/30m meal/i)).toBeDisabled();
    expect(btn(/10m rest/i)).toBeDisabled();
    expect(btn(/end shift/i)).toBeDisabled();
  });

  it('on break: End Break is enabled when the countdown is done, disabled while saving', () => {
    const lp = { punch_type: 'break_start', punch_time: new Date().toISOString() };
    const bs = { canEnd: true, remaining: 0, breakDuration: 10 };
    const h = renderCard({ isClockedIn: false, isOnBreak: true, lastPunch: lp, breakStatus: bs });
    fireEvent.click(btn(/end break/i));
    expect(h.onEndBreak).toHaveBeenCalledTimes(1);
  });

  it('on break + saving: End Break is disabled', () => {
    const lp = { punch_type: 'break_start', punch_time: new Date().toISOString() };
    const bs = { canEnd: true, remaining: 0, breakDuration: 10 };
    renderCard({ isClockedIn: false, isOnBreak: true, lastPunch: lp, breakStatus: bs, isSaving: true });
    expect(btn(/end break/i)).toBeDisabled();
  });

  it('shows the saving line only while a request is in flight', () => {
    renderCard({ isClockedIn: false, isOnBreak: false, lastPunch: null, isSaving: true, savingLabel: 'Saving your punch…' });
    expect(screen.getByRole('status')).toHaveTextContent('Saving your punch…');
  });
});
