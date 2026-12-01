import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';

const rpc = vi.fn();
const authState = { user: { id: 'u1' } };
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return { withTimeout: actual.withTimeout, useAuth: () => ({ user: authState.user, loading: false }) };
});

import { fetchUserRole, useUserRole, ROLE_LOOKUP_TIMEOUT_MS } from './useUserRole';

describe('fetchUserRole', () => {
  beforeEach(() => { rpc.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => vi.useRealTimers());

  it('throws on an RPC error instead of falling back to team_member', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(fetchUserRole('u1')).rejects.toMatchObject({ message: 'boom' });
  });

  it('throws on a null or empty role', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchUserRole('u1')).rejects.toThrow();
    rpc.mockResolvedValue({ data: '', error: null });
    await expect(fetchUserRole('u1')).rejects.toThrow();
  });

  it('rejects after the timeout when the lookup hangs', async () => {
    vi.useFakeTimers();
    rpc.mockReturnValue(new Promise(() => {}));
    const p = fetchUserRole('u1');
    const check = expect(p).rejects.toMatchObject({ message: 'Role lookup timed out' });
    await vi.advanceTimersByTimeAsync(ROLE_LOOKUP_TIMEOUT_MS - 1);
    let settled = false; p.catch(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await check;
  });
});

describe('useUserRole', () => {
  it('retries a failed lookup and ends on the real role, never team_member', async () => {
    rpc.mockReset();
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: 'lock' } })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValue({ data: 'super_admin', error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const qc = new QueryClient();
    qc.setDefaultOptions({ queries: { retryDelay: 1 } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const seen: unknown[] = [];
    const { result } = renderHook(() => { const r = useUserRole(); seen.push(r.role); return r; }, { wrapper });
    await waitFor(() => expect(result.current.role).toBe('super_admin'));
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(seen).not.toContain('team_member');
  });
});

describe('useUserRole user switch', () => {
  it("never shows the previous user's role to the next user while their lookup is pending", async () => {
    rpc.mockReset();
    authState.user = { id: 'userA' };
    rpc.mockImplementation((_fn: string, args: { _user_id: string }) =>
      args._user_id === 'userA' ? Promise.resolve({ data: 'super_admin', error: null }) : new Promise(() => {}));
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const seenForB: unknown[] = [];
    const { result, rerender } = renderHook(() => {
      const r = useUserRole();
      if (authState.user.id === 'userB') seenForB.push(r.role);
      return r;
    }, { wrapper });
    await waitFor(() => expect(result.current.role).toBe('super_admin'));
    authState.user = { id: 'userB' };
    rerender();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('get_user_role', { _user_id: 'userB' }));
    rerender();
    expect(seenForB.length).toBeGreaterThan(0);
    expect(seenForB).not.toContain('super_admin');
    expect(result.current.role).toBeNull();
    authState.user = { id: 'u1' };
  });
});
