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
  todayShift: null, breakStatus: null, locationId: 'loc1', timezone: 'America/Los_Angeles', restBreakMinutes: 10, // store with a 10-minute rest rule (the pre-change tiles)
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
    setup({ ...clockedIn, tabletModeEnabled: true, onOpenApp: vi.fn() });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift', 'openapp']);
    for (const id of ['meal', 'rest', 'endshift', 'openapp']) expect(tile(id)).toBeEnabled();
  });

  it('on shift, tablet mode OFF: no Open app tile at all; Meal, Rest on top, End Shift spans the second row', () => {
    setup({ ...clockedIn, tabletModeEnabled: false, onOpenApp: undefined });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift']);
    expect(screen.queryByRole('button', { name: /open app/i })).toBeNull();
    for (const id of ['meal', 'rest', 'endshift']) expect(tile(id)).toBeEnabled();
    expect(tile('endshift').className).toContain('ssc-tile-span');
    expect(tile('meal').className).not.toContain('ssc-tile-span');
  });

  it('tablet mode OFF is the default when the prop is omitted: no Open app tile', () => {
    setup({ ...clockedIn });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift']);
  });

  it('on shift, tablet mode ON but Open app does not apply (no code held, no onOpenApp): Open app shown greyed + disabled', () => {
    setup({ ...clockedIn, tabletModeEnabled: true, onOpenApp: undefined });
    expect(tileIds()).toEqual(['meal', 'rest', 'endshift', 'openapp']);
    for (const id of ['meal', 'rest', 'endshift']) expect(tile(id)).toBeEnabled();
    expect(tile('openapp')).toBeDisabled();
    expect(tile('endshift').className).not.toContain('ssc-tile-span');
  });

  it('clocked out, tablet mode ON: Clock In is the primary tile; Open app, Meal, Rest greyed + disabled', () => {
    setup({ ...clockedOut, tabletModeEnabled: true });
    expect(tileIds()).toEqual(['clockin', 'openapp', 'meal', 'rest']);
    expect(tile('clockin')).toBeEnabled();
    for (const id of ['openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('clocked out, tablet mode OFF: no Open app; Meal, Rest greyed on top, Clock In spans the second row', () => {
    setup({ ...clockedOut, tabletModeEnabled: false });
    expect(tileIds()).toEqual(['meal', 'rest', 'clockin']);
    expect(screen.queryByRole('button', { name: /open app/i })).toBeNull();
    expect(tile('clockin')).toBeEnabled();
    for (const id of ['meal', 'rest']) expect(tile(id)).toBeDisabled();
    expect(tile('clockin').className).toContain('ssc-tile-span');
  });

  it('clocked out + canClockIn false: Clock In disabled, same as before', () => {
    setup({ ...clockedOut, canClockIn: false });
    expect(tile('clockin')).toBeDisabled();
  });

  it('on break, countdown running, tablet mode ON: primary tile shows "Wait m:ss" and is disabled; the rest greyed', () => {
    setup({ ...onBreakWaiting, tabletModeEnabled: true });
    expect(tileIds()).toEqual(['endbreak', 'openapp', 'meal', 'rest']);
    expect(tile('endbreak')).toHaveTextContent('Wait 2:05');
    for (const id of ['endbreak', 'openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('on break, countdown done, tablet mode ON: "End Break" enabled; Open app, Meal, Rest greyed', () => {
    setup({ ...onBreakDone, tabletModeEnabled: true });
    expect(tile('endbreak')).toHaveTextContent('End Break');
    expect(tile('endbreak')).toBeEnabled();
    for (const id of ['openapp', 'meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('on break, tablet mode OFF: no Open app; Meal, Rest greyed on top, End Break / "Wait m:ss" spans the second row', () => {
    let r = setup({ ...onBreakWaiting, tabletModeEnabled: false });
    expect(tileIds()).toEqual(['meal', 'rest', 'endbreak']);
    expect(screen.queryByRole('button', { name: /open app/i })).toBeNull();
    expect(tile('endbreak')).toHaveTextContent('Wait 2:05');
    expect(tile('endbreak').className).toContain('ssc-tile-span');
    r.unmount();
    setup({ ...onBreakDone, tabletModeEnabled: false });
    expect(tile('endbreak')).toBeEnabled();
    for (const id of ['meal', 'rest']) expect(tile(id)).toBeDisabled();
  });

  it('saving (tap guard): every punch tile is disabled in every state', () => {
    let r = setup({ ...clockedIn, isSaving: true, tabletModeEnabled: true, onOpenApp: vi.fn() });
    for (const id of ['meal', 'rest', 'endshift', 'openapp']) expect(tile(id)).toBeDisabled();
    r.unmount();
    r = setup({ ...clockedOut, isSaving: true, tabletModeEnabled: true });
    expect(tile('clockin')).toBeDisabled();
    r.unmount();
    setup({ ...onBreakDone, isSaving: true, tabletModeEnabled: true });
    expect(tile('endbreak')).toBeDisabled();
  });
});

describe('ShiftSummaryCard Option B: each tile fires the same handler as before', () => {
  it('on shift: Meal -> onBreak(break_start, 30), Rest -> onBreak(break_start, 10), End Shift -> onClockOut, Open app -> onOpenApp', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...clockedIn, tabletModeEnabled: true, onOpenApp });
    fireEvent.click(tile('meal'));
    fireEvent.click(tile('rest'));
    fireEvent.click(tile('endshift'));
    fireEvent.click(tile('openapp'));
    expect(h.onBreak).toHaveBeenNthCalledWith(1, 'break_start', 30, 'unpaid');
    expect(h.onBreak).toHaveBeenNthCalledWith(2, 'break_start', 10, 'paid');
    expect(h.onClockOut).toHaveBeenCalledTimes(1);
    expect(onOpenApp).toHaveBeenCalledTimes(1);
    expect(h.onClockIn).not.toHaveBeenCalled();
    expect(h.onEndBreak).not.toHaveBeenCalled();
  });

  it('clocked out: Clock In -> onClockIn; greyed tiles do nothing', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...clockedOut, tabletModeEnabled: true, onOpenApp });
    fireEvent.click(tile('clockin'));
    for (const id of ['openapp', 'meal', 'rest']) fireEvent.click(tile(id));
    expect(h.onClockIn).toHaveBeenCalledTimes(1);
    expect(h.onBreak).not.toHaveBeenCalled();
    expect(h.onClockOut).not.toHaveBeenCalled();
    expect(onOpenApp).not.toHaveBeenCalled();
  });

  it('on break: End Break -> onEndBreak; greyed tiles do nothing', () => {
    const onOpenApp = vi.fn();
    const { h } = setup({ ...onBreakDone, tabletModeEnabled: true, onOpenApp });
    fireEvent.click(tile('endbreak'));
    for (const id of ['openapp', 'meal', 'rest']) fireEvent.click(tile(id));
    expect(h.onEndBreak).toHaveBeenCalledTimes(1);
    expect(h.onBreak).not.toHaveBeenCalled();
    expect(onOpenApp).not.toHaveBeenCalled();
  });

  it('tablet mode OFF, on shift: Meal, Rest, End Shift call the same handlers', () => {
    const { h } = setup({ ...clockedIn, tabletModeEnabled: false });
    fireEvent.click(tile('meal'));
    fireEvent.click(tile('rest'));
    fireEvent.click(tile('endshift'));
    expect(h.onBreak).toHaveBeenNthCalledWith(1, 'break_start', 30, 'unpaid');
    expect(h.onBreak).toHaveBeenNthCalledWith(2, 'break_start', 10, 'paid');
    expect(h.onClockOut).toHaveBeenCalledTimes(1);
  });

  it('tablet mode OFF: clocked out Clock In -> onClockIn; on break End Break -> onEndBreak', () => {
    let { h, unmount } = setup({ ...clockedOut, tabletModeEnabled: false });
    fireEvent.click(tile('clockin'));
    expect(h.onClockIn).toHaveBeenCalledTimes(1);
    unmount();
    ({ h } = setup({ ...onBreakDone, tabletModeEnabled: false }));
    fireEvent.click(tile('endbreak'));
    expect(h.onEndBreak).toHaveBeenCalledTimes(1);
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
