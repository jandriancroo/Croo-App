import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/integrations/supabase/client', () => {
  const chain: any = {};
  for (const m of ['from', 'select', 'eq', 'or', 'gte', 'order']) chain[m] = () => chain;
  chain.then = (res: any) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: chain };
});

import { ShiftSummaryCard } from './ShiftSummaryCard';
import { isUnpaidBreakNote, breakMinutesFromNote, storeBreakMinutes } from '@/lib/storeBreakLengths';

afterEach(() => cleanup());

// Chrissy fix (Jordan 2026-12-15): the Rest button shows only when the store's
// labor_rules.rest_break_duration is set (> 0). Meal always shows (blank = 30).
const base = {
  user: { id: 'u1', full_name: 'Test Worker', profile_photo_url: null },
  todayShift: null, breakStatus: null, locationId: 'loc1', timezone: 'America/Chicago',
  onBack: () => {}, canClockIn: true, isDayMode: true,
  isClockedIn: true, isOnBreak: false, lastPunch: { punch_type: 'clock_in', punch_time: new Date().toISOString() },
};
function setup(props: Record<string, any>) {
  const h = { onClockIn: vi.fn(), onBreak: vi.fn(), onClockOut: vi.fn(), onEndBreak: vi.fn(), onBack: vi.fn() };
  render(<ShiftSummaryCard {...(base as any)} {...h} {...props} />);
  return h;
}
const tile = (id: string) => document.querySelector('[data-tile="' + id + '"]') as HTMLButtonElement | null;

describe('Punch clock break buttons follow store labor rules', () => {
  it('meal-only rules (rest null): only the Meal button, no Rest button', () => {
    setup({ mealBreakMinutes: 30, restBreakMinutes: null });
    expect(tile('meal')).not.toBeNull();
    expect(screen.getByText('30m Meal')).toBeInTheDocument();
    expect(tile('rest')).toBeNull();
    expect(screen.queryByText(/Rest/)).not.toBeInTheDocument();
    // one tile fewer: Meal takes the full row
    expect(tile('meal')!.className).toContain('ssc-tile-span');
  });

  it('rest 0 or missing also hides Rest; tablet mode keeps Meal full width', () => {
    setup({ restBreakMinutes: 0, tabletModeEnabled: true });
    expect(tile('rest')).toBeNull();
    expect(tile('meal')!.className).toContain('ssc-tile-span');
    cleanup();
    setup({});
    expect(tile('rest')).toBeNull();
    expect(screen.getByText('30m Meal')).toBeInTheDocument();
  });

  it('meal + rest rules: both buttons with the store lengths, and the right break kind', () => {
    const h = setup({ mealBreakMinutes: 20, restBreakMinutes: 15 });
    expect(screen.getByText('20m Meal')).toBeInTheDocument();
    expect(screen.getByText('15m Rest')).toBeInTheDocument();
    fireEvent.click(tile('meal')!);
    fireEvent.click(tile('rest')!);
    expect(h.onBreak).toHaveBeenNthCalledWith(1, 'break_start', 20, 'unpaid');
    expect(h.onBreak).toHaveBeenNthCalledWith(2, 'break_start', 15, 'paid');
  });

  it('no hard-coded 10m Rest or 30m Meal label remains in the card source', () => {
    const src = readFileSync(resolve(__dirname, 'ShiftSummaryCard.tsx'), 'utf8');
    expect(src).not.toContain('10m Rest');
    expect(src).not.toContain('30m Meal');
    expect(src).not.toMatch(/onBreak\('break_start', 10\)/);
  });
});

describe('Saved break notes are classified the same by pay readers', () => {
  // PunchClock writes `${duration} minute ${kind} break`
  const note = (d: number, kind: 'unpaid' | 'paid') => `${d} minute ${kind} break`;
  it('meal notes are unpaid, rest notes are paid', () => {
    expect(isUnpaidBreakNote(note(30, 'unpaid'))).toBe(true);
    expect(isUnpaidBreakNote(note(20, 'unpaid'))).toBe(true);
    expect(isUnpaidBreakNote(note(10, 'paid'))).toBe(false);
    expect(isUnpaidBreakNote(note(15, 'paid'))).toBe(false);
  });
  it('countdown length comes from the note', () => {
    expect(breakMinutesFromNote(note(20, 'unpaid'))).toBe(20);
    expect(breakMinutesFromNote(note(15, 'paid'))).toBe(15);
    expect(breakMinutesFromNote(note(30, 'unpaid'))).toBe(30);
  });
  it('meal length defaults to 30 when blank', () => {
    expect(storeBreakMinutes('unpaid', { meal_break_duration: null, rest_break_duration: null })).toBe(30);
  });
});
