// Store Closures save path: a picked day must be written as that same calendar day.
process.env.TZ = 'America/New_York';

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';

const state: { closures: any } = { closures: null };
const inserts: { table: string; row: any }[] = [];
vi.mock('@/hooks/useStoreClosures', () => ({
  useStoreClosures: () => ({ closures: state.closures, isLoading: false, refetch: vi.fn() }),
  useInvalidateStoreClosures: () => vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: any) => {
        inserts.push({ table, row });
        return Promise.resolve({ error: null });
      },
    }),
  },
}));

import { StoreClosuresSection } from './StoreClosuresSection';

describe('StoreClosuresSection closure date save (America/New_York)', () => {
  beforeEach(() => {
    inserts.length = 0;
    state.closures = { oneOff: [], holidayKeys: [], tableMissing: false };
  });

  it('runs in America/New_York', () => {
    expect(new Date(2026, 11, 24).getTimezoneOffset()).toBe(300);
  });

  it('saves the picked day as the same calendar day', async () => {
    
    render(<StoreClosuresSection locationId="loc" />);
    fireEvent.click(screen.getByRole('button', { name: /Add Closure Date/i }));
    const grid = await screen.findByRole('grid');
    const day24 = Array.from(grid.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === '24' && !b.closest('[data-outside]'))!;
    fireEvent.click(day24);
    await waitFor(() => expect(inserts).toHaveLength(1));
    expect(inserts[0].table).toBe('location_closures');
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-24`;
    expect(inserts[0].row).toEqual({ location_id: 'loc', closure_date: expected, label: null });
  });

  it('shows a saved closure on its own calendar day after reload', () => {
    state.closures = { oneOff: [{ closure_date: '2026-12-24', label: null }], holidayKeys: [], tableMissing: false };
    render(<StoreClosuresSection locationId="loc" />);
    expect(screen.getByText('Dec 24, 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove closure 2026-12-24' })).toBeInTheDocument();
  });
});
