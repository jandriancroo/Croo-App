/* eslint-disable @typescript-eslint/no-explicit-any -- supabase query-builder mock copied from EmployeeProfileDialog.locationAccess.test.tsx */
import type React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'admin', flag: true, failRead: false, orgMembers: [] as any[], scopeRows: null as any[] | null,
  rows: [] as { location_id: string; show_on_schedule: boolean }[],
  writes: [] as { table: string; action: string; payload: any; filters: Record<string, any> }[],
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture', user_metadata: {} } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({
  isAdmin: ['admin', 'org_admin', 'super_admin', 'brand_admin'].includes(state.role),
  isManager: false,
  isSuperAdmin: state.role === 'super_admin',
  canManageAllLocations: ['admin', 'org_admin', 'super_admin'].includes(state.role),
}) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: false }) }));
vi.mock('@/hooks/useOriginalShiftStats', () => ({ useOriginalShiftStats: () => ({ data: undefined, isLoading: false }) }));
vi.mock('@/hooks/useUserManagementData', () => ({ getUserStatusDisplay: () => ({ variant: 'default', label: 'Active' }) }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/lib/permanentDelete', () => ({ canPermanentlyDelete: () => true }));
vi.mock('./PermanentDeleteEmployeeDialog', () => ({ default: () => null }));
vi.mock('@/components/ImageCropDialog', () => ({ ImageCropDialog: () => null }));
vi.mock('@/components/users/EmployeeNewPinField', () => ({ EmployeeNewPinField: () => null }));
vi.mock('@/components/users/MyPunchPinCard', () => ({ MyPunchPinCard: () => null }));
vi.mock('@/components/users/ToastLinkField', () => ({ ToastLinkField: () => null }));
vi.mock('@/components/users/EmployeeRecordsSection', () => ({ EmployeeRecordsSection: () => null }));
vi.mock('@/components/users/I9DocumentsSection', () => ({ I9DocumentsSection: () => null }));
vi.mock('@/components/users/I9RequestDialog', () => ({ I9RequestDialog: () => null }));
vi.mock('@/components/PhotoPickerButton', () => ({ PhotoPickerButton: () => null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: () => Promise.resolve({ data: null, error: null }),
  functions: { invoke: () => { throw new Error('No sends allowed in this test'); } },
  from: (table: string) => {
    const filters: Record<string, any> = {};
    let action = 'read', payload: any;
    const result = () => {
      if (action !== 'read') { state.writes.push({ table, action, payload, filters }); return { data: null, error: null }; }
      const data = table === 'user_locations' ? state.rows : table === 'profiles' ? { all_locations_enabled: state.flag, full_name: 'Fixture Employee', email: 'fixture@example.invalid', birthday: null }
        : table === 'locations' ? (filters.id ? { organization_id: 'sandbox-org' } : (state.scopeRows ?? [{ id: 'a', name: 'Sandbox A' }, { id: 'b', name: 'Sandbox B' }]))
        : table === 'organization_members' ? state.orgMembers : [];
      return { data, error: state.failRead && table === 'user_locations' ? new Error('fixture unavailable') : null };
    };
    const q: any = { select: () => q, eq: (key: string, value: any) => { filters[key] = value; return q; },
      in: (key: string, value: any) => { filters[key] = value; return q; }, order: () => q,
      single: async () => result(), then: (resolve: any) => resolve(result()),
      insert: (value: any) => { action = 'insert'; payload = value; return q; },
      update: (value: any) => { action = 'update'; payload = value; return q; },
      delete: () => { action = 'delete'; return q; } };
    return q;
  },
} }));

import { ScheduleProfileOverlay } from './ScheduleProfileOverlay';

afterEach(cleanup);

const scheduleProfile = {
  id: 'emp-1', full_name: 'Aubrey Adams', nickname: null, profile_photo_url: null,
  email: 'aubrey@example.invalid', phone_number: null, birthday: null, is_active: true,
  created_at: '2026-01-05T12:00:00Z', first_login_at: null, appears_on_schedule: true, role: 'team_member',
};

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}

function renderOverlay(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(client, 'invalidateQueries');
  render(
    <MemoryRouter initialEntries={['/schedule']}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="/schedule" element={<ScheduleProfileOverlay profile={scheduleProfile} currentLocationId="loc-1" onClose={onClose} />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { onClose, spy };
}

describe('ScheduleProfileOverlay', () => {
  it('shows the existing employee profile dialog on the schedule route', async () => {
    state.role = 'admin';
    renderOverlay();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByText(/Aubrey Adams/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('closing the dialog returns to the schedule (onClose) without navigating', async () => {
    state.role = 'admin';
    const { onClose } = renderOverlay();
    await screen.findByRole('dialog');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('dialog gates itself: admin sees the Admin tab', async () => {
    state.role = 'admin';
    renderOverlay();
    await screen.findByRole('dialog');
    expect(screen.getByRole('tab', { name: 'Admin' })).toBeInTheDocument();
  });

  it('dialog gates itself: a manager does not see the Admin tab, same as /users', async () => {
    state.role = 'manager';
    renderOverlay();
    await screen.findByRole('dialog');
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Work' })).toBeInTheDocument();
  });

  it('renders nothing when no profile is selected', () => {
    const client = new QueryClient();
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ScheduleProfileOverlay profile={null} onClose={vi.fn()} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
