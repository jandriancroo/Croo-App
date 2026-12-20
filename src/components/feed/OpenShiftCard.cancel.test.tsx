import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  me: 'owner-1',
  role: { role: 'employee', isManager: false } as { role: string; isManager: boolean },
  offer: null as any,
  claims: [] as any[],
  rpcCalls: [] as { fn: string; args: any }[],
  rpcError: null as any,
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toastMock) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => state.role }));
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string) => {
    const q: any = {};
    for (const m of ['select', 'eq', 'order', 'in', 'limit']) q[m] = () => q;
    q.single = async () => ({ data: state.offer, error: null });
    q.maybeSingle = async () => ({ data: { full_name: 'Me', nickname: null }, error: null });
    q.then = (res: any, rej: any) => Promise.resolve({ data: table === 'shift_offer_claims' ? state.claims : [], error: null }).then(res, rej);
    return q;
  };
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (t: string) => chain(t),
      auth: { getUser: async () => ({ data: { user: { id: state.me } } }) },
      channel: () => channel,
      removeChannel: () => {},
      rpc: async (fn: string, args: any) => {
        state.rpcCalls.push({ fn, args });
        if (!state.rpcError) state.offer = { ...state.offer, status: 'cancelled' };
        return { data: null, error: state.rpcError };
      },
    },
  };
});

import { OpenShiftCard } from './OpenShiftCard';

const offer = (status = 'available', offeredBy = 'owner-1') => ({
  id: 'offer-1', status,
  shift: { id: 'shift-1', shift_date: '2026-12-23', start_time: '06:45:00', end_time: '13:00:00', template: { position: 'Crew', color: null } },
  offered_by: { id: offeredBy, full_name: 'Krissy Christian', nickname: null },
  claimed_by: null,
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  render(<QueryClientProvider client={qc}><OpenShiftCard offerId="offer-1" /></QueryClientProvider>);
  return spy;
}

beforeEach(() => {
  state.me = 'owner-1'; state.role = { role: 'employee', isManager: false };
  state.offer = offer(); state.claims = []; state.rpcCalls = []; state.rpcError = null;
  toastMock.success.mockClear(); toastMock.error.mockClear();
});
afterEach(cleanup);

describe('OpenShiftCard cancel', () => {
  it('poster sees Cancel, not Claim', async () => {
    mount();
    expect(await screen.findByRole('button', { name: 'Cancel shift offer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
  });

  it('manager who posted the shift sees Cancel + Assign, never Claim', async () => {
    state.role = { role: 'manager', isManager: true };
    mount();
    expect(await screen.findByRole('button', { name: 'Cancel shift offer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
  });

  it('another team member sees Claim and no Cancel', async () => {
    state.me = 'crew-2';
    mount();
    expect(await screen.findByRole('button', { name: 'Claim' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel shift offer' })).not.toBeInTheDocument();
  });

  it('manager on someone else\'s shift keeps Claim + Assign and can Cancel', async () => {
    state.me = 'mgr-9'; state.role = { role: 'general_manager', isManager: false };
    mount();
    expect(await screen.findByRole('button', { name: 'Claim' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel shift offer' })).toBeInTheDocument();
  });

  it('a started shift shows no Cancel', async () => {
    const qc = new QueryClient();
    render(<QueryClientProvider client={qc}><OpenShiftCard offerId="offer-1" started /></QueryClientProvider>);
    expect(await screen.findByText('Shift started')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel shift offer' })).not.toBeInTheDocument();
  });

  it('Cancel opens a confirm dialog; only "Cancel offer" calls cancel_shift_offer, then toasts and refreshes Shift Swaps', async () => {
    state.offer = offer('claimed');
    state.claims = [{ id: 'c1', user_id: 'crew-2', created_at: 'x', profile: {} }];
    const spy = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel shift offer' }));
    expect(await screen.findByText('Cancel shift offer?')).toBeInTheDocument();
    expect(screen.getByText(/Your shift stays on your schedule and is removed from Shift Swaps\./)).toBeInTheDocument();
    expect(screen.getByText(/1 person has claimed it/)).toBeInTheDocument();
    expect(state.rpcCalls).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Keep offer' }));
    await waitFor(() => expect(screen.queryByText('Cancel shift offer?')).not.toBeInTheDocument());
    expect(state.rpcCalls).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel shift offer' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel offer' }));
    await waitFor(() => expect(state.rpcCalls).toEqual([{ fn: 'cancel_shift_offer', args: { _offer_id: 'offer-1' } }]));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Shift offer cancelled'));
    expect(spy).toHaveBeenCalledWith({ queryKey: ['open-shift-offers'] });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel shift offer' })).not.toBeInTheDocument());
  });

  it('shows the server error and keeps the row when cancel is refused', async () => {
    state.rpcError = { message: 'This shift has already started' };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel shift offer' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel offer' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('This shift has already started'));
    expect(toastMock.success).not.toHaveBeenCalled();
  });
});
