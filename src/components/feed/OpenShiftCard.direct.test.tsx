import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  me: 'maya',
  role: { role: 'employee', isManager: false } as { role: string; isManager: boolean },
  offer: null as any,
  rpcCalls: [] as { fn: string; args: any }[],
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toastMock) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => state.role }));
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string) => {
    const q: any = {};
    for (const m of ['select', 'eq', 'order', 'in', 'limit']) q[m] = () => q;
    q.single = async () => ({ data: state.offer, error: null });
    q.maybeSingle = async () => ({ data: table === 'profiles' ? { id: 'maya', full_name: 'Maya Lopez', nickname: null } : null, error: null });
    q.then = (res: any, rej: any) => Promise.resolve({ data: [], error: null }).then(res, rej);
    return q;
  };
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (t: string) => chain(t),
      auth: { getUser: async () => ({ data: { user: { id: state.me } } }) },
      channel: () => channel,
      removeChannel: () => {},
      rpc: async (fn: string, args: any) => { state.rpcCalls.push({ fn, args }); return { data: null, error: null }; },
    },
  };
});
vi.mock('@/components/schedule/ShiftMarketplaceDialogs', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    AssignShiftDialog: (p: any) => p.open ? (
      <div data-testid="picker" data-title={p.title} data-exclude={(p.excludeIds || []).join(',')}>
        <button onClick={() => p.onPick({ id: 'leo', name: 'Leo Park' }, { flags: [], claimed: false })}>pick leo</button>
      </div>
    ) : null,
  };
});

import { OpenShiftCard } from './OpenShiftCard';

const direct = (over: any = {}) => ({
  id: 'offer-1', status: 'available', offer_target: 'direct', offered_to_user_id: 'maya', direct_state: 'pending', direct_action_role: null,
  offered_by_user_id: 'owner',
  shift: { id: 'shift-1', shift_date: '2026-12-19', start_time: '10:00:00', end_time: '16:00:00', template: { position: 'Bowl', color: null } },
  offered_by: { id: 'owner', full_name: 'Krissy Christian', nickname: null },
  claimed_by: null,
  ...over,
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(<QueryClientProvider client={qc}><OpenShiftCard offerId="offer-1" /></QueryClientProvider>);
  return container;
}
beforeEach(() => {
  state.me = 'maya'; state.role = { role: 'employee', isManager: false }; state.offer = direct(); state.rpcCalls = [];
  toastMock.success.mockClear();
});
afterEach(cleanup);

describe('OpenShiftCard direct offer', () => {
  it('recipient sees Claim + Deny; Deny calls decline_direct_shift_offer', async () => {
    mount();
    expect(await screen.findByText('Offered to you')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Claim' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(state.rpcCalls).toEqual([{ fn: 'decline_direct_shift_offer', args: { _offer_id: 'offer-1' } }]));
  });

  it('another team member sees nothing (hidden card)', async () => {
    state.me = 'leo';
    const c = mount();
    await waitFor(() => expect(c.textContent).not.toMatch(/Loading/));
    expect(screen.queryByText(/Dec 19/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
  });

  it('offerer sees "Offered to Maya" while pending, no Deny', async () => {
    state.me = 'owner';
    mount();
    expect(await screen.findByText('Offered to Maya')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deny' })).not.toBeInTheDocument();
  });

  it('after deny: offerer sees passed + Pick someone else / Send to pool; redirect reuses the same offer row', async () => {
    state.me = 'owner';
    state.offer = direct({ direct_state: 'declined' });
    mount();
    expect(await screen.findByText('Maya passed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pick someone else' }));
    const picker = await screen.findByTestId('picker');
    expect(picker).toHaveAttribute('data-title', 'Pick someone else');
    expect(picker.getAttribute('data-exclude')).toContain('owner');
    expect(picker.getAttribute('data-exclude')).toContain('maya');
    fireEvent.click(screen.getByRole('button', { name: 'pick leo' }));
    await waitFor(() => expect(state.rpcCalls).toEqual([{ fn: 'redirect_direct_shift_offer', args: { _offer_id: 'offer-1', _to_user_id: 'leo' } }]));
    fireEvent.click(screen.getByRole('button', { name: 'Send to pool' }));
    await waitFor(() => expect(state.rpcCalls).toHaveLength(2));
    expect(state.rpcCalls[1]).toEqual({ fn: 'send_direct_shift_offer_to_pool', args: { _offer_id: 'offer-1' } });
  });

  it('manager sees the passed card in Chat and can act for the recipient', async () => {
    state.me = 'mgr'; state.role = { role: 'manager', isManager: true };
    state.offer = direct({ direct_state: 'declined' });
    mount();
    expect(await screen.findByText('Maya passed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick someone else' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send to pool' })).toBeInTheDocument();
  });

  it('manager on a pending direct offer sees Deny for them, which calls manager_decline_direct_shift_offer', async () => {
    state.me = 'mgr'; state.role = { role: 'manager', isManager: true };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Deny for them' }));
    await waitFor(() => expect(state.rpcCalls).toEqual([{ fn: 'manager_decline_direct_shift_offer', args: { _offer_id: 'offer-1' } }]));
  });

  it('pool offers keep today\'s buttons: Claim for others, never Deny', async () => {
    state.me = 'leo';
    state.offer = direct({ offer_target: 'pool', offered_to_user_id: null, direct_state: null });
    mount();
    expect(await screen.findByRole('button', { name: 'Claim' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deny' })).not.toBeInTheDocument();
  });
});
