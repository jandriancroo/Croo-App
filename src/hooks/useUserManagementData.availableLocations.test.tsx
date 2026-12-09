import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUserManagementData } from './useUserManagementData';

// Records every filter applied to each table read so we can assert the active-store filter.
const fixture = vi.hoisted(() => ({
  superAdmin: false,
  orgMemberships: [] as { organization_id: string }[],
  userLocations: [] as { location_id: string }[],
  reads: [] as { table: string; filters: string[] }[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: () => ({ isAdmin: true, isManager: false, isSuperAdmin: fixture.superAdmin, loading: false }),
}));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: (table: string) => {
    const read = { table, filters: [] as string[] }; fixture.reads.push(read);
    const result = () => ({
      data: table === 'organization_members' ? fixture.orgMemberships
        : table === 'user_locations' ? fixture.userLocations
        : [],
      error: null,
    });
    const q: any = {
      select: () => q,
      eq: (col: string, val: unknown) => { read.filters.push(`eq:${col}=${String(val)}`); return q; },
      in: (col: string) => { read.filters.push(`in:${col}`); return q; },
      is: () => q,
      order: () => q,
      single: async () => result(),
      then: (resolve: any) => resolve(result()),
    };
    return q;
  },
  rpc: async () => ({ data: [], error: null }),
} }));

function Consumer() {
  const data = useUserManagementData();
  return <span data-testid="count">{data.availableLocations.length}</span>;
}
function open() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Consumer /></QueryClientProvider></MemoryRouter>);
}
const locationReads = () => fixture.reads.filter(r => r.table === 'locations');

beforeEach(() => { fixture.superAdmin = false; fixture.orgMemberships = []; fixture.userLocations = []; fixture.reads = []; });
afterEach(cleanup);

it('super admin branch: availableLocations only reads active stores', async () => {
  fixture.superAdmin = true;
  open();
  await waitFor(() => expect(locationReads().length).toBeGreaterThan(0));
  for (const read of locationReads()) expect(read.filters).toContain('eq:is_active=true');
});

it('org member branch: availableLocations only reads active stores', async () => {
  fixture.orgMemberships = [{ organization_id: 'org-a' }, { organization_id: 'org-b' }];
  open();
  await waitFor(() => expect(locationReads().length).toBeGreaterThan(0));
  for (const read of locationReads()) {
    expect(read.filters).toContain('in:organization_id');
    expect(read.filters).toContain('eq:is_active=true');
  }
});

it('user_locations fallback branch: availableLocations only reads active stores', async () => {
  fixture.userLocations = [{ location_id: 'store-1' }];
  open();
  await waitFor(() => expect(locationReads().length).toBeGreaterThan(0));
  for (const read of locationReads()) {
    expect(read.filters).toContain('in:id');
    expect(read.filters).toContain('eq:is_active=true');
  }
});
