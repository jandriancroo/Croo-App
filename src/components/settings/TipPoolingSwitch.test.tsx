import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';

const state: { row: any; isAdmin: boolean; updates: any[] } = { row: null, isAdmin: true, updates: [] };
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isAdmin: state.isAdmin }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
      update: (vals: any) => {
        state.updates.push(vals);
        return { eq: () => ({ select: async () => ({ data: [{ id: 's1' }], error: null }) }) };
      },
      insert: async () => ({ error: null }),
    }),
  },
}));

import { TipPoolingSwitch } from './TipPoolingSwitch';

const show = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><TipPoolingSwitch locationId="loc-1" /></QueryClientProvider>);
};

afterEach(cleanup);
beforeEach(() => { state.row = { id: 's1', tip_pooling_enabled: true }; state.isAdmin = true; state.updates = []; });

describe('TipPoolingSwitch', () => {
  it('uses the shared compact light-green settings toggle', async () => {
    show();
    const sw = await screen.findByRole('switch', { name: 'Tip pooling' });
    expect(sw).toHaveAttribute('data-variant', 'compact');
    expect(sw.className).toContain('data-[state=checked]:bg-green-500/20');
    expect(sw.className).not.toContain('bg-primary');
  });

  it('renders "Tip pooling" with the helper line, ON by default', async () => {
    show();
    expect(screen.getByText('Tip pooling')).toBeInTheDocument();
    expect(screen.getByText(/Turn off if this store doesn't pool tips\. Pay period close will skip the tip sync\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Tip pooling' })).toHaveAttribute('data-state', 'checked'));
  });

  it('shows OFF when the store saved false, and turning it back on saves true', async () => {
    state.row = { id: 's1', tip_pooling_enabled: false };
    show();
    const sw = screen.getByRole('switch', { name: 'Tip pooling' });
    await waitFor(() => expect(sw).toHaveAttribute('data-state', 'unchecked'));
    fireEvent.click(sw);
    await waitFor(() => expect(state.updates).toEqual([{ tip_pooling_enabled: true }]));
  });

  it('turning it off saves false for this store', async () => {
    show();
    const sw = screen.getByRole('switch', { name: 'Tip pooling' });
    await waitFor(() => expect(sw).toHaveAttribute('data-state', 'checked'));
    await waitFor(() => expect(sw).toBeEnabled());
    fireEvent.click(sw);
    await waitFor(() => expect(state.updates).toEqual([{ tip_pooling_enabled: false }]));
  });

  it('non-admins see it disabled', async () => {
    state.isAdmin = false;
    show();
    expect(screen.getByRole('switch', { name: 'Tip pooling' })).toBeDisabled();
  });

  it('is placed inside each POS card: QuBeyond, Clover, Aloha (IntegrationsSection) and Toast', () => {
    const integ = readFileSync('src/components/settings/IntegrationsSection.tsx', 'utf8');
    const dialog = (type: string) => {
      const start = integ.indexOf(`<Dialog open={editingIntegration === '${type}'}`);
      expect(start).toBeGreaterThan(-1);
      const end = integ.indexOf('</Dialog>', start);
      return integ.slice(start, end);
    };
    for (const pos of ['qubeyond', 'clover', 'aloha']) {
      expect(dialog(pos)).toContain('<TipPoolingSwitch locationId={locationId} />');
    }
    const toast = readFileSync('src/components/location/ToastIntegrationCard.tsx', 'utf8');
    expect(toast).toContain('<TipPoolingSwitch locationId={locationId} />');
    // Not on non-POS cards (PFG, Produce Alliance).
    expect(dialog('pfg')).not.toContain('TipPoolingSwitch');
    expect(dialog('pa')).not.toContain('TipPoolingSwitch');
  });

  it('pay period close gates the tip sync on the store switch', () => {
    const hook = readFileSync('src/hooks/usePayrollData.tsx', 'utf8');
    expect(hook).toContain('const tipPoolingEnabled = await fetchTipPoolingEnabled(currentLocation.id);');
    expect(hook).toContain('shouldSyncTipsOnClose({');
  });
});
