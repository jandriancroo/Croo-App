/* eslint-disable @typescript-eslint/no-explicit-any -- supabase query-builder mock copied from EmployeeProfileDialog.locationAccess.test.tsx */
import type React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'admin', flag: true, wageRow: null as null | { can_view: boolean; hourly_wage: number | null }, failRead: false, orgMembers: [] as any[], scopeRows: null as any[] | null,
  rows: [] as { location_id: string; show_on_schedule: boolean }[],
  writes: [] as { table: string; action: string; payload: any; filters: Record<string, any> }[],
  selects: [] as { table: string; cols: string }[],
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture', user_metadata: {} } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({
  isAdmin: ['admin', 'org_admin', 'super_admin', 'brand_admin'].includes(state.role),
  isManager: ['manager', 'admin', 'org_admin', 'super_admin', 'brand_admin'].includes(state.role),
  isSuperAdmin: state.role === 'super_admin',
  canManageAllLocations: ['admin', 'org_admin', 'super_admin'].includes(state.role),
}) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: false }) }));
vi.mock('@/hooks/useOriginalShiftStats', () => ({ useOriginalShiftStats: () => ({ data: undefined, isLoading: false }) }));
// Stand-in for the /users hook: real React state for the dialog flags, no-op handlers.
// Records whether it was mounted (it loads the whole location users list on /users).
const um = vi.hoisted(() => ({ mounts: 0, hook: null as any }));

vi.mock('@/hooks/useUserManagementData', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserManagementData')>();
  const React = await import('react');
  um.hook = () => {
    React.useEffect(() => { um.mounts += 1; }, []);
    const [viewingUser, setViewingUser] = React.useState<any>(null);
    const [isProfileDialogOpen, setIsProfileDialogOpen] = React.useState(false);
    const [isWageDialogOpen, setIsWageDialogOpen] = React.useState(false);
    const [editingWageUser, setEditingWageUser] = React.useState<any>(null);
    const [isWageHistoryDialogOpen, setIsWageHistoryDialogOpen] = React.useState(false);
    const [viewingWageHistory, setViewingWageHistory] = React.useState<any>(null);
    const [isResendDialogOpen, setIsResendDialogOpen] = React.useState(false);
    const [resendUser, setResendUser] = React.useState<any>(null);
    const [isTempPasswordDialogOpen, setIsTempPasswordDialogOpen] = React.useState(false);
    const [tempPasswordUser, setTempPasswordUser] = React.useState<any>(null);
    const [tempPassword, setTempPassword] = React.useState('');
    const noop = () => {};
    const base: any = new Proxy({}, {
      get: (t: any, k: string) => {
        if (k in t) return t[k];
        if (typeof k === 'string' && !/^(set|handle|copy|fetch|can)/.test(k) && (/(Open|ing)$/.test(k) || /^is[A-Z]/.test(k))) return false;
        if (k === 'selectedUsers') return new Set();
        if (k === 'users' || k === 'availableLocations' || k === 'wageHistory') return [];
        if (typeof k === 'string' && /(Email|Name|Password|Link|Wage|Notes|Date)$/.test(k)) return '';
        if (k in t) return t[k];
        return noop;
      },
    });
    return Object.assign(base, {
      isAdmin: ['admin', 'org_admin', 'super_admin', 'brand_admin'].includes(state.role),
      viewingUser, setViewingUser, isProfileDialogOpen, setIsProfileDialogOpen,
      isWageDialogOpen, setIsWageDialogOpen, editingWageUser, setEditingWageUser,
      isWageHistoryDialogOpen, setIsWageHistoryDialogOpen, viewingWageHistory, setViewingWageHistory,
      isResendDialogOpen, setIsResendDialogOpen, resendUser,
      isTempPasswordDialogOpen, setIsTempPasswordDialogOpen, tempPasswordUser, setTempPasswordUser,
      tempPassword, setTempPassword,
      currentLocation: { id: 'loc-1' },
      fetchUsers: async () => {},
      handleOpenResendDialog: (u: any) => { setResendUser(u); setIsResendDialogOpen(true); },
      handleResetPassword: noop,
    });
  };
  return { ...orig, useUserManagementData: () => um.hook() };
});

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
  rpc: (fn: string) => Promise.resolve({ data: fn === 'get_visible_wages_batch' && state.wageRow ? [{ user_id: 'emp-1', ...state.wageRow }] : null, error: null }),
  functions: { invoke: () => { throw new Error('No sends allowed in this test'); } },
  from: (table: string) => {
    const filters: Record<string, any> = {};
    let action = 'read', payload: any;
    const result = () => {
      if (action !== 'read') { state.writes.push({ table, action, payload, filters }); return { data: null, error: null }; }
      const data = table === 'user_locations' ? state.rows : table === 'profiles' ? { all_locations_enabled: state.flag, id: 'emp-1', full_name: 'Aubrey Adams', email: 'aubrey@example.invalid', is_active: true, appears_on_schedule: true, created_at: '2026-01-05T12:00:00Z', first_login_at: '2026-02-01T12:00:00Z', birthday: null }
        : table === 'locations' ? (filters.id ? { organization_id: 'sandbox-org' } : (state.scopeRows ?? [{ id: 'a', name: 'Sandbox A' }, { id: 'b', name: 'Sandbox B' }]))
        : table === 'organization_members' ? state.orgMembers : [];
      return { data, error: state.failRead && table === 'user_locations' ? new Error('fixture unavailable') : null };
    };
    const q: any = { select: (cols?: string) => { state.selects.push({ table, cols: cols ?? '*' }); return q; }, eq: (key: string, value: any) => { filters[key] = value; return q; },
      in: (key: string, value: any) => { filters[key] = value; return q; }, order: () => q, gte: () => q, lte: () => q, is: () => q,
      single: async () => result(), maybeSingle: async () => result(), then: (resolve: any) => resolve(result()),
      insert: (value: any) => { action = 'insert'; payload = value; return q; },
      update: (value: any) => { action = 'update'; payload = value; return q; },
      delete: () => { action = 'delete'; return q; } };
    return q;
  },
} }));

import { ScheduleProfileOverlay } from './ScheduleProfileOverlay';
import { PROFILE_SAFE_COLUMNS } from '@/lib/profileColumns';

afterEach(() => {
  cleanup();
  state.selects = [];
  um.mounts = 0;
  state.wageRow = null;
});

// What the schedule roster row carries now: no contact columns.
const scheduleProfile = { id: 'emp-1', full_name: 'Aubrey Adams', nickname: null, profile_photo_url: null };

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
    expect(screen.getAllByText('Employee Profile').length).toBeGreaterThan(0);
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

  it('fetches only that one person\'s profile row, with the /users select (PROFILE_SAFE_COLUMNS)', async () => {
    state.role = 'admin';
    renderOverlay();
    await screen.findByRole('dialog');
    const profileSelects = state.selects.filter((s) => s.table === 'profiles');
    expect(profileSelects.some((s) => s.cols === PROFILE_SAFE_COLUMNS)).toBe(true);
  });

  it('admin: wage History button opens the /users wage history dialog instead of being dead', async () => {
    state.role = 'admin';
    renderOverlay();
    await screen.findByRole('dialog');
    const work = screen.getByRole('tab', { name: 'Work' });
    fireEvent.mouseDown(work);
    fireEvent.click(work);
    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    expect(await screen.findByText('Wage History')).toBeInTheDocument();
  });

  it('wage ladder (0144): a person the viewer may see -> real wage in the header and Work tab', async () => {
    state.role = 'admin';
    state.wageRow = { can_view: true, hourly_wage: 22 };
    renderOverlay();
    await screen.findByRole('dialog');
    expect(await screen.findByTestId('header-wage')).toHaveTextContent('$22.00/hr');
  });

  it('wage ladder (0144): a same/higher-rank person -> no wage anywhere (no $, no $15), no wage Edit / History', async () => {
    state.role = 'admin';
    state.wageRow = { can_view: false, hourly_wage: null };
    renderOverlay();
    const dialog = await screen.findByRole('dialog');
    const work = screen.getByRole('tab', { name: 'Work' });
    fireEvent.mouseDown(work);
    fireEvent.click(work);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Work' })).toHaveAttribute('data-state', 'active'));
    expect(screen.queryByTestId('header-wage')).not.toBeInTheDocument();
    expect(screen.queryByText('Hourly Wage')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/\$\d|\/hr/);
  });

  it('admin: Re-invite on the Admin tab opens the /users re-invite dialog (profile closes first, overlay stays)', async () => {
    state.role = 'admin';
    const { onClose } = renderOverlay();
    await screen.findByRole('dialog');
    const admin = screen.getByRole('tab', { name: 'Admin' });
    fireEvent.mouseDown(admin);
    fireEvent.click(admin);
    fireEvent.click(await screen.findByRole('button', { name: 'Re-invite' }));
    expect(await screen.findByText('Re-invite User')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('team member: nothing is fetched and no dialog renders', async () => {
    state.role = 'team_member';
    const { onClose } = renderOverlay();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(state.selects.filter((s) => s.table === 'profiles')).toHaveLength(0);
    expect(um.mounts).toBe(0);
    void onClose;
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
