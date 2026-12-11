import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const state: { closures: any } = { closures: null };
vi.mock('@/hooks/useStoreClosures', () => ({
  useStoreClosures: () => ({ closures: state.closures, isLoading: false, refetch: vi.fn() }),
  useInvalidateStoreClosures: () => vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn() } }));

import { StoreClosuresSection } from './StoreClosuresSection';

describe('StoreClosuresSection', () => {
  beforeEach(() => { state.closures = { oneOff: [], holidayKeys: [], tableMissing: false }; });

  it('before migration 0143: shows a note, no controls, no crash', () => {
    state.closures = { oneOff: [], holidayKeys: [], tableMissing: true };
    render(<StoreClosuresSection locationId="loc" />);
    expect(screen.getByText(/aren't turned on yet/i)).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('shows all 8 holidays unchecked by default, separate from Blackout Dates', () => {
    render(<StoreClosuresSection locationId="loc" />);
    expect(screen.getByText('Closures')).toBeInTheDocument();
    expect(screen.getByText(/Not the same as Blackout Dates/i)).toBeInTheDocument();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(8);
    boxes.forEach((b) => expect(b).toHaveAttribute('data-state', 'unchecked'));
    expect(screen.getByText('Thanksgiving Day')).toBeInTheDocument();
    expect(screen.getByText(/4th Thursday of November/)).toBeInTheDocument();
  });

  it('shows ticked holidays and one-off dates with notes', () => {
    state.closures = { oneOff: [{ closure_date: '2027-02-02', label: 'Remodel' }], holidayKeys: ['thanksgiving'], tableMissing: false };
    render(<StoreClosuresSection locationId="loc" />);
    expect(screen.getByRole('checkbox', { name: /Thanksgiving Day/ })).toHaveAttribute('data-state', 'checked');
    expect(screen.getByText(/Feb 2, 2027/)).toBeInTheDocument();
    expect(screen.getByText(/Remodel/)).toBeInTheDocument();
  });
});
