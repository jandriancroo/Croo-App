import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ inserts: [] as any[], rpcCalls: [] as any[] }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/lib/shiftMarketplace', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    loadOfferShift: async () => ({ id: 'shift-1', user_id: 'owner', location_id: 'loc', shift_date: '2026-12-19' }),
    loadAssignCandidates: async () => [
      { id: 'owner', name: 'Maya Owner', line: '', tag: null, sixthDay: false, dayCount: 1, blocked: null, group: 'clear' },
      { id: 'maya', name: 'Maya Lopez', line: 'Free', tag: null, sixthDay: false, dayCount: 1, blocked: null, group: 'clear' },
      { id: 'leo', name: 'Leo Park', line: 'Off', tag: null, sixthDay: true, dayCount: 6, blocked: null, group: 'clear' },
    ],
  };
});
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string) => {
    const q: any = {};
    for (const m of ['select', 'eq', 'order', 'in', 'limit']) q[m] = () => q;
    q.single = async () => ({ data: { user_id: 'owner', schedules: { location_id: 'loc' } }, error: null });
    q.insert = (row: any) => { state.inserts.push({ table, row }); return { select: () => ({ single: async () => ({ data: { id: 'o1' }, error: null }) }) }; };
    q.then = (res: any, rej: any) => Promise.resolve({ data: [], error: null, count: 0 }).then(res, rej);
    return q;
  };
  return {
    supabase: {
      from: (t: string) => chain(t),
      auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
      rpc: async (fn: string, args: any) => { state.rpcCalls.push({ fn, args }); return { data: 'new-offer', error: null }; },
    },
  };
});

import { ShiftOfferDialog } from './ShiftOfferDialog';

const shift = { id: 'shift-1', user_id: 'owner', location_id: 'loc', shift_date: '2026-12-19', start_time: '10:00:00', end_time: '16:00:00', template: { position: 'Bowl' } };
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ShiftOfferDialog open onOpenChange={() => {}} shift={shift} /></QueryClientProvider>);
}
beforeEach(() => { state.inserts = []; state.rpcCalls = []; });
afterEach(cleanup);

describe('Offer Up: Pool vs One person', () => {
  it('Pool is preselected and still inserts a normal pool offer (no RPC)', async () => {
    mount();
    expect(await screen.findByRole('radio', { name: 'Pool' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Offer to pool' }));
    await waitFor(() => expect(state.inserts).toHaveLength(1));
    expect(state.inserts[0].row).toMatchObject({ shift_id: 'shift-1', offered_by_user_id: 'owner', status: 'available' });
    expect(state.rpcCalls).toHaveLength(0);
  });

  it('One person lists the store crew without the owner; picking one calls offer_shift_direct', async () => {
    mount();
    fireEvent.click(await screen.findByRole('radio', { name: 'One person' }));
    expect(await screen.findByRole('option', { name: /Maya Lopez/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Leo Park/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Maya Owner/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Offer to one person' })).toBeDisabled();
    fireEvent.click(screen.getByRole('option', { name: /Maya Lopez/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Offer to Maya' }));
    await waitFor(() => expect(state.rpcCalls).toEqual([{ fn: 'offer_shift_direct', args: { _shift_id: 'shift-1', _to_user_id: 'maya' } }]));
    expect(state.inserts).toHaveLength(0);
  });
});
