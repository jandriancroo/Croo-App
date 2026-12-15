import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/integrations/supabase/client', () => {
  const chain: any = {};
  for (const m of ['from', 'select', 'eq', 'or', 'gte', 'order']) chain[m] = () => chain;
  chain.then = (res: any) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: chain };
});

import { ShiftSummaryCard } from './ShiftSummaryCard';

// Option B layout (Jordan picked, Dec 14 2026): 2x2 tiles, Back inside the card, status pill,
// "Powered by" + logo at the bottom of the card. These tests check which tiles are enabled in each
// state and that each tile calls the same handler the old buttons called.

const base = {
  user: { id: 'u1', full_name: 'Test Worker', profile_photo_url: null },
  todayShift: null, breakStatus: null, locationId: 'loc1', timezone: 'America/Los_Angeles',
  onBack: () => {}, canClockIn: true, isDayMode: true,
};
const lp = (t: string) => ({ punch_type: t, punch_time: new Date().toISOString() });
const clockedIn = { isClockedIn: true, isOnBreak: false, lastPunch: lp('clock_in') };
const clockedOut = { isClockedIn: false, isOnBreak: false, lastPunch: null };
const onBreakWaiting = { isClockedIn: false, isOnBreak: true, lastPunch: lp('break_start'), breakStatus: { canEnd: false, remaining: 125, breakDuration: 10 } };
const onBreakDone = { isClockedIn: false, isOnBreak: true, lastPunch: lp('break_start'), breakStatus: { canEnd: true, remaining: 0, breakDuration: 10 } };

function setup(props: Record<string, any>) {
  const h = { onClockIn: vi.fn(), onBreak: vi.fn(), onClockOut: vi.fn(), onEndBreak: vi.fn(), onOpenApp: vi.fn(), onBack: vi.fn(), onExitPunchClock: vi.fn() };
  const r = render(<ShiftSummaryCard {...(base as any)} {...h} {...props} />);
  return { h, ...r };
}
const tile = (id: string) => document.querySelector('[data-tile="' + id + '"]') as HTMLButtonElement;
const tileIds = () => [...document.querySelectorAll('[data-tile]')].map((e) => e.getAttribute('data-tile'));

describe('ShiftSummaryCard Option B: tiles per state', () => {
  it('on shift, tablet mode ON: Meal, Rest, End Shift, Open app all enabled, in that order', () => {
    setup({ ...clockedIn, onOpenApp: vi.fn() });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift', 'openapp']);
    for (const id of ['meal', 'rest', 'endshift', 'openapp']) expect(tile(id)).toBeEnabled();
  });

  it('on shift, tablet mode OFF (no onOpenApp): Open app greyed + disabled, punch tiles enabled', () => {
    setup({ ...clockedIn, onOpenApp: undefined });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift', 'openapp']);
    for (const id of ['meal', 'rest', 'endshift']) expect(tile(id)).toBeEnabled();
    expect(tile('openapp')).toBeDisabled();
  });

  it('clocked out: Clock In is the primary tile, the other three are greyed + disabled (tablet mode on or off)', () => {
    for (const extra of [{}, { onOpenApp: vi.fn() }]) {
      const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...clockedOut} onClockIn={() => {}} onBreak={() => {}} onClockOut={() => {}} onEndBreak={() => {}} {...extra} />);
      expect(tileIds()).toEqual(['clockin', 'openapp', 'meal', 'rest']);
      expect(tile('clockin')).toBeEnabled();
      for (const id of ['openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
      unmount();
    }
  });

  it('clocked out + canClockIn false: Clock In disabled, same as before', () => {
    setup({ ...clockedOut, canClockIn: false });
    expect(tile('clockin')).toBeDisabled();
  });

  it('on break, countdown running: primary tile shows "Wait m:ss" and is disabled; the rest greyed', () => {
    setup({ ...onBreakWaiting });
    expect(tileIds()).toEqual(['endbreak', 'openapp', 'meal', 'rest']);
    expect(tile('endbreak')).toHaveTextContent('Wait 2:05');
    for (const id of ['endbreak', 'openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('on break, countdown done: "End Break" enabled; Open app, Meal, Rest greyed', () => {
    setup({ ...onBreakDone, onOpenApp: vi.fn() });
    expect(tile('endbreak')).toHaveTextContent('End Break');
    expect(tile('endbreak')).toBeEnabled();
    for (const id of ['openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('saving (tap guard): every punch tile is disabled in every state', () => {
    let r = setup({ ...clockedIn, isSaving: true, onOpenApp: vi.fn() });
    for (const id of ['meal', 'rest', 'endshift', 'openapp']) expect(tile(id)).toBeDisabled();
    r.unmount();
    r = setup({ ...clockedOut, isSaving: true });
    expect(tile('clockin')).toBeDisabled();
    r.unmount();
    setup({ ...onBreakDone, isSaving: true });
    expect(tile('endbreak')).toBeDisabled();
  });
});

describe('ShiftSummaryCard Option B: each tile fires the same handler as before', () => {
  it('on shift: Meal -> onBreak(break_start, 30), Rest -> onBreak(break_start, 10), End Shift -> onClockOut, Open app -> onOpenApp', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...clockedIn, onOpenApp });
    fireEvent.click(tile('meal'));
    fireEvent.click(tile('rest'));
    fireEvent.click(tile('endshift'));
    fireEvent.click(tile('openapp'));
    expect(h.onBreak).toHaveBeenNthCalledWith(1, 'break_start', 30);
    expect(h.onBreak).toHaveBeenNthCalledWith(2, 'break_start', 10);
    expect(h.onClockOut).toHaveBeenCalledTimes(1);
    expect(onOpenApp).toHaveBeenCalledTimes(1);
    expect(h.onClockIn).not.toHaveBeenCalled();
    expect(h.onEndBreak).not.toHaveBeenCalled();
  });

  it('clocked out: Clock In -> onClockIn; greyed tiles do nothing', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...clockedOut, onOpenApp });
    fireEvent.click(tile('clockin'));
    for (const id of ['openapp', 'meal', 'rest']) fireEvent.click(tile(id));
    expect(h.onClockIn).toHaveBeenCalledTimes(1);
    expect(h.onBreak).not.toHaveBeenCalled();
    expect(h.onClockOut).not.toHaveBeenCalled();
    expect(onOpenApp).not.toHaveBeenCalled();
  });

  it('on break: End Break -> onEndBreak; greyed tiles do nothing', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...onBreakDone, onOpenApp });
    fireEvent.click(tile('endbreak'));
    for (const id of ['openapp', 'meal', 'rest']) fireEvent.click(tile(id));
    expect(h.onEndBreak).toHaveBeenCalledTimes(1);
    expect(h.onBreak).not.toHaveBeenCalled();
    expect(onOpenApp).not.toHaveBeenCalled();
  });

  it('Back (inside the card) -> onBack', () => {
    const { h } = setup({ ...clockedIn });
    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    expect(h.onBack).toHaveBeenCalledTimes(1);
  });
});

describe('ShiftSummaryCard Option B: header, exit gate, logo', () => {
  it('Back and the status pill are inside the card; pill text follows the state', () => {
    let r = setup({ ...clockedIn });
    const back = screen.getByRole('button', { name: /^back$/i });
    expect(back.closest('.ssc-card')).not.toBeNull();
    expect(screen.getByText('Clocked In').closest('.ssc-card')).not.toBeNull();
    r.unmount();
    r = setup({ ...onBreakDone });
    expect(screen.getByText('On Break')).toBeInTheDocument();
    r.unmount();
    setup({ ...clockedOut });
    expect(screen.getByText('Clocked Out')).toBeInTheDocument();
  });

  it('Exit Punch Clock keeps the role gate: managers and above only', () => {
    for (const role of ['manager', 'admin', 'org_admin', 'brand_admin', 'super_admin']) {
      const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...clockedIn} onClockIn={() => {}} onBreak={() => {}} onClockOut={() => {}} onEndBreak={() => {}} onExitPunchClock={() => {}} userRole={role} />);
      expect(screen.getByRole('button', { name: /exit punch clock/i })).toBeInTheDocument();
      unmount();
    }
    for (const role of ['shift_lead', 'team_member', null]) {
      const { unmount } = render(<ShiftSummaryCard {...(base as any)} {...clockedIn} onClockIn={() => {}} onBreak={() => {}} onClockOut={() => {}} onEndBreak={() => {}} onExitPunchClock={() => {}} userRole={role} />);
      expect(screen.queryByRole('button', { name: /exit punch clock/i })).toBeNull();
      unmount();
    }
  });

  it('"Powered by" + Croo logo sit at the bottom inside the card', () => {
    setup({ ...clockedIn });
    const label = screen.getByText('Powered by');
    expect(label.closest('.ssc-card')).not.toBeNull();
    const img = screen.getByAltText('Croo') as HTMLImageElement;
    expect(img.closest('.ssc-footer')).not.toBeNull();
    expect(img.className).toContain('opacity-70');
  });

  it('Meal shows "Unpaid" and Rest shows "Paid" (meal = unpaid, rest = paid in the break rules)', () => {
    setup({ ...clockedIn });
    expect(tile('meal')).toHaveTextContent('Unpaid');
    expect(tile('rest')).toHaveTextContent('Paid');
  });
});
