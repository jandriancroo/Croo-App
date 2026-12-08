import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { useUserRole, type AppRole } from './useUserRole';
const fixture = vi.hoisted(() => ({ role: 'team_member' }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture' }, loading: false }), withTimeout: (promise: any) => promise }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: () => Promise.resolve({ data: fixture.role, error: null }) } }));
afterEach(cleanup);
it.each(['team_member','shift_manager_in_training','shift_manager','scheduling_manager','manager','brand_admin','admin','org_admin','super_admin'] as AppRole[])('canManageAllLocations for %s matches the exact guard tier', async role => {
  fixture.role = role;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useUserRole(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.role).toBe(role));
  expect(result.current.canManageAllLocations).toBe(['admin', 'org_admin', 'super_admin'].includes(role));
});
