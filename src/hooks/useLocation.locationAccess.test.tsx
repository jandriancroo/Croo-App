import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LocationProvider, useLocation } from './useLocation';
const fixture = vi.hoisted(() => ({ rows: [] as any[], flag: true, pairing: null as any, device: false, reads: [] as { table: string; select: string }[], user: { id: 'fixture', user_metadata: { is_punch_device: false } } }));
vi.mock('@/lib/auth', () => ({ useAuth: () => { fixture.user.user_metadata.is_punch_device = fixture.device; return { user: fixture.user }; } }));
vi.mock('@/lib/punchDevicePairing', () => ({ getPairing: () => fixture.pairing }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  from: (table: string) => {
    const read = { table, select: '' }; fixture.reads.push(read);
    const result = () => ({ data: table === 'profiles' ? { all_locations_enabled: fixture.flag, default_location_id: null } : fixture.rows, error: null });
    const q: any = { select: (columns: string) => { read.select = columns; return q; }, eq: () => q, single: async () => result(), then: (resolve: any) => resolve(result()) }; return q;
  },
} }));
function Consumer() { const access = useLocation(); return <div><span data-testid="loading">{String(access.loading)}</span><span data-testid="stores">{access.locations.map(l => l.id).join(',')}</span><span data-testid="current">{access.currentLocation?.id || 'none'}</span></div>; }
function open() { render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><LocationProvider><Consumer /></LocationProvider></QueryClientProvider></MemoryRouter>); }
beforeEach(() => { localStorage.clear(); fixture.flag = true; fixture.rows = []; fixture.pairing = null; fixture.device = false; fixture.reads = []; });
afterEach(cleanup);
it('zero assignment rows returns no stores and clears a stale cached selection, even when flagged', async () => {
  localStorage.setItem('currentLocationCache', JSON.stringify({ id: 'stale', name: 'Stale' }));
  open(); await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  expect(screen.getByTestId('stores')).toBeEmptyDOMElement(); expect(screen.getByTestId('current')).toHaveTextContent('none');
  expect(fixture.reads.map(r => r.table)).toEqual(['profiles', 'user_locations']);
  expect(fixture.reads.find(r => r.table === 'profiles')?.select).toBe('default_location_id');
  expect(localStorage.getItem('currentLocationCache')).toBeNull();
});
it('flagged user with one row gets only that active assigned store', async () => {
  fixture.rows = [{ locations: { id: 'sandbox', name: 'Sandbox', is_active: true, organization_id: 'org' } }];
  open(); await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  expect(screen.getByTestId('stores')).toHaveTextContent(/^sandbox$/); expect(screen.getByTestId('current')).toHaveTextContent('sandbox');
  expect(fixture.reads.some(r => r.table === 'locations')).toBe(false);
});
it('paired-device short circuit still supplies the paired store with no profile or assignment read', async () => {
  fixture.device = true; fixture.pairing = { location: { id: 'paired-sandbox', name: 'Sandbox', organization_id: 'org', store_number: 'test' } };
  open(); await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  expect(screen.getByTestId('stores')).toHaveTextContent(/^paired-sandbox$/); expect(screen.getByTestId('current')).toHaveTextContent('paired-sandbox');
  expect(fixture.reads).toEqual([]); expect(localStorage.getItem('currentLocationId')).toBe('paired-sandbox');
});
it('normal users cannot use a cached pairing credential to expand access', async () => {
  fixture.pairing = { location: { id: 'paired-sandbox', name: 'Sandbox' } };
  open(); await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  expect(screen.getByTestId('stores')).toBeEmptyDOMElement(); expect(fixture.reads).toHaveLength(2);
});
