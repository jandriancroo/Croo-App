import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeProfileDialog } from './EmployeeProfileDialog';

// Optional gender in the "Edit name" dialog (migration 0139). Gender is read/written only through
// the RPCs get_profile_gender / set_profile_gender, never as a profiles column.
const state = vi.hoisted(() => ({
  gender: null as string | null,
  getError: null as null | { message: string },
  setError: null as null | { message: string },
  rpcCalls: [] as { fn: string; args: any }[],
  writes: [] as { table: string; action: string; payload: any }[],
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture', user_metadata: {} } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({
  isAdmin: true, isManager: true, isSuperAdmin: false, canManageAllLocations: true, role: 'admin',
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
  rpc: (fn: string, args: any) => {
    state.rpcCalls.push({ fn, args });
    if (fn === 'get_profile_gender') return Promise.resolve({ data: state.getError ? null : state.gender, error: state.getError });
    if (fn === 'set_profile_gender') {
      if (!state.setError) state.gender = args._gender;
      return Promise.resolve({ data: args._gender, error: state.setError });
    }
    return Promise.resolve({ data: null, error: null });
  },
  functions: { invoke: () => { throw new Error('No sends allowed in this test'); } },
  from: (table: string) => {
    let action = 'read', payload: any;
    const result = () => {
      if (action !== 'read') { state.writes.push({ table, action, payload }); return { data: null, error: null }; }
      const data = table === 'user_locations' ? [{ location_id: 'a', show_on_schedule: true }]
        : table === 'profiles' ? { all_locations_enabled: false, full_name: 'Fixture Employee', email: 'fixture@example.invalid', birthday: null }
        : table === 'locations' ? [{ id: 'a', name: 'Sandbox A' }] : [];
      return { data, error: null };
    };
    const q: any = { select: () => q, eq: () => q, in: () => q, order: () => q,
      single: async () => result(), then: (resolve: any) => resolve(result()),
      insert: (v: any) => { action = 'insert'; payload = v; return q; },
      update: (v: any) => { action = 'update'; payload = v; return q; },
      delete: () => { action = 'delete'; return q; } };
    return q;
  },
} }));

// jsdom lacks these; Radix Select calls them when it opens.
beforeEach(() => {
  (Element.prototype as any).scrollIntoView = vi.fn();
  (Element.prototype as any).hasPointerCapture = vi.fn(() => false);
  (Element.prototype as any).releasePointerCapture = vi.fn();
});

const employee = { id: 'fixture', full_name: 'Fixture Employee', email: 'fixture@example.invalid', profile_photo_url: null, phone_number: null, birthday: null, employee_pin: null, created_at: '2026-12-07T12:00:00Z', is_active: true, appears_on_schedule: true, first_login_at: null };
function wrapper(children: React.ReactNode) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>;
}
async function openProfile() {
  render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={employee as any}
    availableLocations={[{ id: 'a', name: 'Sandbox A' }]}
    currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled());
}
async function openNameDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
  await screen.findByRole('dialog', { name: 'Edit name' });
}
const genderCalls = (fn: string) => state.rpcCalls.filter((c) => c.fn === fn);

beforeEach(() => { state.gender = null; state.getError = null; state.setError = null; state.rpcCalls = []; state.writes = []; });
afterEach(cleanup);

describe('Edit name dialog: optional gender', () => {
  it('shows the optional Gender dropdown in the Edit name dialog only, not in the header', async () => {
    await openProfile();
    expect(genderCalls('get_profile_gender')).toHaveLength(0); // nothing fetched until the dialog opens
    await openNameDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Gender' });
    expect(trigger).toHaveTextContent('Not set');
    expect(genderCalls('get_profile_gender')).toEqual([{ fn: 'get_profile_gender', args: { _user_id: 'fixture' } }]);
    const header = screen.getByTestId('header-name-row');
    expect(header).not.toHaveTextContent(/gender|male|female/i);
  });

  it('shows the saved value and saves a new one through set_profile_gender, name in the same profiles update', async () => {
    state.gender = 'female';
    await openProfile();
    await openNameDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Gender' });
    expect(trigger).toHaveTextContent('Female');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Prefer not to say' }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Fixture Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(genderCalls('set_profile_gender')).toEqual([
      { fn: 'set_profile_gender', args: { _user_id: 'fixture', _gender: 'prefer_not_to_say' } },
    ]));
    const profileUpdates = state.writes.filter((w) => w.table === 'profiles' && w.action === 'update');
    expect(profileUpdates).toHaveLength(1);
    expect(profileUpdates[0].payload).toEqual({ full_name: 'Fixture Renamed', nickname: null });
    expect(profileUpdates[0].payload).not.toHaveProperty('gender');
  });

  it('clears gender back to not set (null) and skips the RPC when unchanged', async () => {
    state.gender = 'male';
    await openProfile();
    await openNameDialog();
    const trigger = await screen.findByRole('combobox', { name: 'Gender' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit name' })).not.toBeInTheDocument());
    expect(genderCalls('set_profile_gender')).toHaveLength(0);

    await openNameDialog();
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Gender' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Not set' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(genderCalls('set_profile_gender')).toEqual([
      { fn: 'set_profile_gender', args: { _user_id: 'fixture', _gender: null } },
    ]));
    expect(trigger).toBeTruthy();
  });

  it('hides Gender when the RPC refuses (coworker) and still saves name/nickname without calling set_profile_gender', async () => {
    state.getError = { message: 'not allowed' };
    await openProfile();
    await openNameDialog();
    await waitFor(() => expect(genderCalls('get_profile_gender')).toHaveLength(1));
    expect(screen.queryByRole('combobox', { name: 'Gender' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Fixture Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.writes).toContainEqual(expect.objectContaining({ table: 'profiles', action: 'update', payload: { full_name: 'Fixture Renamed', nickname: null } })));
    expect(genderCalls('set_profile_gender')).toHaveLength(0);
  });
});
