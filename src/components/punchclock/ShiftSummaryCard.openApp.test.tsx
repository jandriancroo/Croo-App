import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/integrations/supabase/client', () => {
  const chain: any = {};
  for (const m of ['from', 'select', 'eq', 'or', 'gte', 'order']) chain[m] = () => chain;
  chain.then = (res: any) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: chain };
});

import { ShiftSummaryCard } from './ShiftSummaryCard';
import { shouldShowOpenApp } from '@/lib/tabletMode';

const base = {
  user: { id: 'u1', full_name: 'Test Worker', profile_photo_url: null },
  todayShift: null, breakStatus: null, locationId: 'loc1', timezone: 'America/Los_Angeles',
  onBack: () => {}, canClockIn: true, isDayMode: true,
  onClockIn: () => {}, onBreak: () => {}, onClockOut: () => {}, onEndBreak: () => {},
};
const clockedIn = { isClockedIn: true, isOnBreak: false, lastPunch: { punch_type: 'clock_in', punch_time: new Date().toISOString() } };
const onBreak = { isClockedIn: false, isOnBreak: true, lastPunch: { punch_type: 'break_start', punch_time: new Date().toISOString() }, breakStatus: { canEnd: false, remaining: 300, breakDuration: 10 } };
const clockedOut = { isClockedIn: false, isOnBreak: false, lastPunch: null };

describe('shouldShowOpenApp (button visibility rule)', () => {
  it('true only with Tablet mode on + clocked in + not on break + a code from this screen', () => {
    expect(shouldShowOpenApp({ tabletModeEnabled: true, isClockedIn: true, isOnBreak: false, hasCode: true })).toBe(true);
    expect(shouldShowOpenApp({ tabletModeEnabled: false, isClockedIn: true, isOnBreak: false, hasCode: true })).toBe(false);
    expect(shouldShowOpenApp({ tabletModeEnabled: true, isClockedIn: false, isOnBreak: false, hasCode: true })).toBe(false);
    expect(shouldShowOpenApp({ tabletModeEnabled: true, isClockedIn: false, isOnBreak: true, hasCode: true })).toBe(false);
    expect(shouldShowOpenApp({ tabletModeEnabled: true, isClockedIn: true, isOnBreak: false, hasCode: false })).toBe(false);
  });
});

describe('ShiftSummaryCard Open app button', () => {
  it('without onOpenApp (Tablet mode off) no Open app button in any state, and the punch buttons are exactly the same set', () => {
    for (const st of [clockedIn, onBreak, clockedOut]) {
      const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...st} />);
      expect(screen.queryByRole('button', { name: /open app/i })).toBeNull();
      unmount();
    }
    const { container: off } = render(<ShiftSummaryCard {...(base as any)} {...clockedIn} />);
    const offButtons = [...off.querySelectorAll('button')].map((b) => b.textContent);
    expect(offButtons).toEqual(expect.arrayContaining(['30m Meal', '10m Rest', 'End Shift']));
    expect(offButtons.some((t) => /open app/i.test(t || ''))).toBe(false);
  });

  it('with onOpenApp and clocked in: Open app sits under End Shift and calls the handler; punch buttons unchanged', () => {
    const onOpenApp = vi.fn();
    const onClockOut = vi.fn();
    render(<ShiftSummaryCard {...(base as any)} {...clockedIn} onClockOut={onClockOut} onOpenApp={onOpenApp} />);
    fireEvent.click(screen.getByRole('button', { name: /open app/i }));
    expect(onOpenApp).toHaveBeenCalledTimes(1);
    expect(onClockOut).not.toHaveBeenCalled();
    const labels = [...document.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels.indexOf('Open app')).toBe(labels.indexOf('End Shift') + 1);
  });

  it('on break or clocked out the button never shows even if a handler is passed', () => {
    for (const st of [onBreak, clockedOut]) {
      const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...st} onOpenApp={() => {}} />);
      expect(screen.queryByRole('button', { name: /open app/i })).toBeNull();
      unmount();
    }
  });

  it('disabled while a punch is saving or while opening', () => {
    const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...clockedIn} onOpenApp={() => {}} isSaving />);
    expect(screen.getByRole('button', { name: /open app/i })).toBeDisabled();
    unmount();
    render(<ShiftSummaryCard {...(base as any)} {...clockedIn} onOpenApp={() => {}} openAppBusy />);
    expect(screen.getByRole('button', { name: /opening/i })).toBeDisabled();
  });
});
