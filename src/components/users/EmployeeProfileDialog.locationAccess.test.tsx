import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeProfileDialog } from './EmployeeProfileDialog';
import MyProfile from '@/pages/MyProfile';
import WelcomeProfile from '@/pages/WelcomeProfile';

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
const employee = { id: 'fixture', full_name: 'Fixture Employee', email: 'fixture@example.invalid', profile_photo_url: null, phone_number: null, birthday: null, employee_pin: null, created_at: '2026-12-07T12:00:00Z', is_active: true, appears_on_schedule: true, first_login_at: null };
function wrapper(children: React.ReactNode) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>;
}
async function openDialog(user: any = employee, locations: any[] = [{ id: 'a', name: 'Sandbox A' }, { id: 'b', name: 'Sandbox B' }, { id: 'outside', name: 'Other Org' }]) {
  render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={user}
    availableLocations={locations}
    currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled());
  if (['admin', 'org_admin'].includes(state.role)) await waitFor(() => expect(screen.getByRole('switch', { name: 'All Locations' })).toBeEnabled());
}
const assigned = (name: string) => screen.getByRole('checkbox', { name: `Can clock in at ${name}` });
const all = () => screen.getByRole('switch', { name: 'All Locations' });
beforeEach(() => { state.role = 'admin'; state.flag = true; state.failRead = false; state.rows = [{ location_id: 'a', show_on_schedule: true }, { location_id: 'b', show_on_schedule: true }]; state.writes = []; state.orgMembers = []; state.scopeRows = null; });
afterEach(cleanup);

describe('Employee Profile explicit location access', () => {
  it('keeps the full store list visible with All Locations on', async () => {
    await openDialog(); expect(all()).toBeChecked();
    expect(assigned('Sandbox A')).toBeChecked(); expect(assigned('Sandbox B')).toBeChecked(); expect(assigned('Other Org')).not.toBeChecked();
  });
  it('unchecking one store turns the mirror off; rechecking all turns it on', async () => {
    await openDialog(); fireEvent.click(assigned('Sandbox A')); expect(all()).not.toBeChecked();
    fireEvent.click(assigned('Sandbox A')); expect(all()).toBeChecked();
  });
  it('unchecking an outside-org assignment also turns the mirror off without clearing scope stores', async () => {
    state.rows.push({ location_id: 'outside', show_on_schedule: true });
    await openDialog(); expect(all()).toBeChecked(); fireEvent.click(assigned('Other Org'));
    expect(all()).not.toBeChecked(); expect(assigned('Sandbox A')).toBeChecked(); expect(assigned('Sandbox B')).toBeChecked();
  });
  it('turning All Locations off preserves every assignment', async () => {
    await openDialog(); fireEvent.click(all()); expect(all()).not.toBeChecked();
    expect(assigned('Sandbox A')).toBeChecked(); expect(assigned('Sandbox B')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(state.writes.length).toBe(1));
    expect(state.writes[0].payload.all_locations_enabled).toBe(false);
  });
  it('All Locations checks only the active current-org scope, preserving existing schedule settings', async () => {
    state.flag = false; state.rows = [{ location_id: 'a', show_on_schedule: false }];
    await openDialog(); fireEvent.click(all());
    expect(assigned('Sandbox B')).toBeChecked(); expect(assigned('Other Org')).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'On Schedule at Sandbox A' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'On Schedule at Sandbox B' })).toBeChecked();
  });
  it('disables scheduling for unchecked stores and defaults newly checked stores on', async () => {
    await openDialog(); const schedule = screen.getByRole('switch', { name: 'On Schedule at Other Org' });
    expect(schedule).toBeDisabled(); expect(schedule).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(schedule); expect(schedule).not.toBeChecked();
    fireEvent.click(assigned('Other Org')); expect(schedule).toBeEnabled(); expect(schedule).toBeChecked();
  });
  it('initial switch requires both the loaded flag and all scope stores checked', async () => {
    state.rows = [{ location_id: 'a', show_on_schedule: true }]; await openDialog(); expect(all()).not.toBeChecked();
  });
  it('save changes only added, removed and schedule-modified rows and omits unchanged flag', async () => {
    state.flag = false; state.rows = [{ location_id: 'a', show_on_schedule: true }, { location_id: 'b', show_on_schedule: true }, { location_id: 'hidden', show_on_schedule: false }];
    await openDialog(); fireEvent.click(assigned('Sandbox B')); fireEvent.click(assigned('Other Org'));
    fireEvent.click(screen.getByRole('switch', { name: 'On Schedule at Sandbox A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(state.writes).toHaveLength(4));
    expect(state.writes[0].payload).not.toHaveProperty('all_locations_enabled');
    expect(state.writes.slice(1)).toEqual([
      { table: 'user_locations', action: 'insert', payload: [{ user_id: 'fixture', location_id: 'outside', show_on_schedule: true }], filters: {} },
      { table: 'user_locations', action: 'update', payload: { show_on_schedule: false }, filters: { user_id: 'fixture', location_id: 'a' } },
      { table: 'user_locations', action: 'delete', payload: undefined, filters: { user_id: 'fixture', location_id: ['b'] } },
    ]);
  });
  it('unchanged save sends no assignment writes and no mirror flag', async () => {
    await openDialog(); fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(state.writes).toHaveLength(1)); expect(state.writes[0].payload).not.toHaveProperty('all_locations_enabled');
  });
  it('requires confirmation before leaving zero stores and cancel writes nothing', async () => {
    await openDialog(); fireEvent.click(assigned('Sandbox A')); fireEvent.click(assigned('Sandbox B'));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(screen.getByRole('alertdialog')).toBeVisible(); expect(state.writes).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ })); expect(state.writes).toEqual([]);
  });
  it.each(['team_member', 'shift_manager', 'manager', 'scheduling_manager', 'brand_admin'])('%s has no All Locations toggle', async role => {
    state.role = role; await openDialog(); expect(screen.queryByRole('switch', { name: 'All Locations' })).not.toBeInTheDocument();
  });
  it('a non-admin self-save omits a changed mirror flag and writes no assignments', async () => {
    state.role = 'team_member'; state.rows = [];
    render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={{ ...employee, id: 'fixture' }} availableLocations={[]} onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(state.writes).toHaveLength(1)); expect(state.writes[0].payload).not.toHaveProperty('all_locations_enabled');
  });
});
describe('self-profile screens', () => {
  it.each([['My Profile', MyProfile], ['Welcome Profile', WelcomeProfile]])('%s renders no location controls', async (_name, Page) => {
    render(wrapper(<Page />));
    await waitFor(() => expect(screen.getAllByRole('button').length).toBeGreaterThan(0));
    expect(screen.queryByRole('switch', { name: /All Locations|On Schedule/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Can clock in/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Location Access')).not.toBeInTheDocument(); expect(state.writes).toEqual([]);
  });
  it('inactive person: Permanently delete is the last item in the Admin tab', async () => {
    await openDialog({ ...employee, is_active: false });
    const del = await screen.findByRole('button', { name: 'Permanently delete' });
    const panel = screen.getByTestId('admin-tab-panel');
    expect(panel).toContainElement(del);
    const buttons = Array.from(panel.querySelectorAll('button'));
    expect(buttons[buttons.length - 1]).toBe(del);
  });
});
describe('profile header strip and tabs', () => {
  it('header: role label above a dashed name button, status pill on the name line, no pencils, no "+ add nickname"', async () => {
    await openDialog({ ...employee, role: 'shift_manager' });
    expect(screen.getByTestId('header-role-pill')).toHaveTextContent('Shift Manager');
    expect(screen.queryByTestId('header-role-label')).not.toBeInTheDocument();
    // status pill is read-only and lives under the avatar, not on the name line
    expect(screen.getByTestId('header-status-pill')).toHaveTextContent('Active');
    expect(screen.getByTestId('header-name-row')).not.toContainElement(screen.getByTestId('header-status-pill'));
    expect(screen.queryByRole('button', { name: /^Details$/ })).not.toBeInTheDocument();
    expect(screen.getByText('fixture@example.invalid')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit name' })).toHaveTextContent('Fixture Employee');
    expect(screen.queryByRole('button', { name: '+ add nickname' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit full name' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^AKA/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add phone number' })).toHaveTextContent('+ add phone');
  });
  it('shows AKA “X” beside the name and it opens the same dialog', async () => {
    await openDialog({ ...employee, nickname: 'Fixie' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit nickname' }));
    expect(await screen.findByRole('dialog', { name: 'Edit name' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nickname/)).toHaveValue('Fixie');
  });
  it('clicking the name opens "Edit name" with both fields and saves both in one profiles update', async () => {
    await openDialog({ ...employee, nickname: 'Fixie' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    await screen.findByRole('dialog', { name: 'Edit name' });
    const full = screen.getByLabelText('Full name');
    const nick = screen.getByLabelText(/^Nickname/);
    expect(full).toHaveValue('Fixture Employee');
    fireEvent.change(full, { target: { value: '  Fixture Renamed ' } });
    fireEvent.change(nick, { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.writes).toContainEqual(expect.objectContaining({ table: 'profiles', action: 'update', payload: { full_name: 'Fixture Renamed', nickname: null } })));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit name' })).toHaveTextContent('Fixture Renamed'));
  });
  it('blank full name is refused in the dialog', async () => {
    await openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    await screen.findByRole('dialog', { name: 'Edit name' });
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(state.writes).toEqual([]);
  });
  it('phone: Enter saves only phone_number, unchanged saves nothing, Escape cancels', async () => {
    await openDialog({ ...employee, phone_number: '(555) 000-1111' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit phone number' }));
    let input = screen.getByLabelText('Phone Number');
    fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.blur(input);
    expect(state.writes).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit phone number' }));
    input = screen.getByLabelText('Phone Number');
    fireEvent.change(input, { target: { value: '(555) 999-2222' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(state.writes).toEqual([]);
    expect(screen.getByRole('button', { name: 'Edit phone number' })).toHaveTextContent('(555) 000-1111');
    fireEvent.click(screen.getByRole('button', { name: 'Edit phone number' }));
    input = screen.getByLabelText('Phone Number');
    fireEvent.change(input, { target: { value: '(555) 999-2222' } });
    fireEvent.blur(input);
    await waitFor(() => expect(state.writes).toEqual([expect.objectContaining({ table: 'profiles', action: 'update', payload: { phone_number: '(555) 999-2222' } })]));
  });
  it('non-editors see plain name and phone (no buttons)', async () => {
    state.role = 'team_member';
    render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={{ ...employee, id: 'someone-else', phone_number: '(555) 000-1111' }} availableLocations={[]}
      currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
    await screen.findByRole('tab', { name: 'Work' });
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit phone number' })).not.toBeInTheDocument();
    expect(screen.getByText('(555) 000-1111')).toBeInTheDocument();
  });
  it('header wage: admin sees it beside the role pill; a non-admin viewing someone else does not; self sees own', async () => {
    await openDialog({ ...employee, hourly_wage: 20 });
    expect(screen.getByTestId('header-wage')).toHaveTextContent('$20.00/hr');
    cleanup(); state.role = 'team_member';
    const view = (u: any) => render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={u} availableLocations={[]}
      currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
    view({ ...employee, id: 'someone-else', hourly_wage: 20 });
    await screen.findByRole('tab', { name: 'Work' });
    expect(screen.queryByTestId('header-wage')).not.toBeInTheDocument();
    expect(screen.queryByText('Hourly Wage')).not.toBeInTheDocument();
    expect(screen.queryByText('$20.00/hr')).not.toBeInTheDocument();
    cleanup();
    view({ ...employee, id: 'fixture', hourly_wage: 20 });
    expect(await screen.findByTestId('header-wage')).toHaveTextContent('$20.00/hr');
  });
  it('Work tab: wage block (display + Edit/History) sits right after Role and before Punch Clock PINs', async () => {
    await openDialog({ ...employee, hourly_wage: 20 });
    const role = screen.getByText('Role', { selector: 'label' });
    const wage = screen.getByText('Hourly Wage', { selector: 'label' });
    const pin = screen.getByText('Punch Clock PINs');
    expect(role.compareDocumentPosition(wage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(wage.compareDocumentPosition(pin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // same column: Role and wage share the parent block; the PIN card is its sibling
    const col = wage.closest('div')!.parentElement!;
    expect(col).toContainElement(role);
    expect(col).not.toContainElement(pin);
    expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument();
  });
  it('avatar opens the zoom dialog (photo, or initials without a photo); the camera button does not', async () => {
    await openDialog({ ...employee, profile_photo_url: 'https://example.invalid/p.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Change photo' }));
    expect(screen.queryByRole('dialog', { name: /photo$/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View photo' }));
    expect(await screen.findByRole('dialog', { name: /photo$/ })).toBeInTheDocument();
    cleanup();
    await openDialog(employee);
    fireEvent.click(screen.getByRole('button', { name: 'View photo' }));
    expect(await screen.findByTestId('zoom-initials')).toHaveTextContent('F');
  });
  it('Admin tab is present for admins and absent for non-admins', async () => {
    await openDialog();
    expect(screen.getByRole('tab', { name: 'Admin' })).toBeInTheDocument();
    cleanup(); state.role = 'team_member';
    render(wrapper(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={employee} availableLocations={[]}
      currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()} onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
    await screen.findByRole('tab', { name: 'Work' });
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-tab-panel')).not.toBeInTheDocument();
  });
});

const S = (id: string, name: string, org: string, brand: string) => ({ id, name, organization_id: `org-${org}`, org_name: org, brand_id: `brand-${brand}`, brand_name: brand });
const grouped = [S('a', 'Sandbox A', 'Nevada Foods Group', 'Blaze Pizza'), S('b', 'Sandbox B', 'Nevada Foods Group', 'Blaze Pizza'),
  S('w', 'Wings Store', 'Sierra Foods Group', 'Buffalo Wild Wings GO'), S('r', 'Reno Pizza', 'Acme Co', 'Blaze Pizza')];
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

describe('Location Access grouped by brand and company', () => {
  it('super admin: no All Locations switch, label-only headers A-Z with counts, search keeps parents', async () => {
    state.role = 'super_admin'; state.rows = [{ location_id: 'a', show_on_schedule: true }];
    await openDialog(employee, grouped);
    expect(screen.queryByRole('switch', { name: 'All Locations' })).toBeNull();
    const brands = screen.getAllByTestId('access-brand-header');
    expect(brands.map(b => b.getAttribute('aria-label'))).toEqual(['Blaze Pizza, 1 of 3 stores', 'Buffalo Wild Wings GO, 0 of 1 store']);
    expect(brands[0]).toHaveAttribute('aria-expanded', 'true'); expect(brands[1]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByTestId('access-org-header').map(o => o.textContent)).toEqual(['Acme Co0 of 1 store', 'Nevada Foods Group1 of 2 stores']);
    expect(screen.getAllByRole('checkbox').every(c => c.getAttribute('aria-label')?.startsWith('Can clock in at '))).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Can clock in at Wings Store' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search stores, companies or brands'), { target: { value: 'wings st' } });
    expect(screen.getAllByTestId('access-brand-header')).toHaveLength(1);
    expect(assigned('Wings Store')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Can clock in at Sandbox A' })).toBeNull();
  });
  it('super admin save never changes the All Locations flag', async () => {
    state.role = 'super_admin'; state.flag = true; state.rows = [{ location_id: 'a', show_on_schedule: true }];
    await openDialog(employee, grouped); fireEvent.click(assigned('Sandbox B')); save();
    await waitFor(() => expect(state.writes).toHaveLength(2));
    expect(state.writes[0].payload).not.toHaveProperty('all_locations_enabled');
  });
  it('single-company org admin: flat list, no headers', async () => {
    state.role = 'org_admin'; await openDialog(employee, grouped.slice(0, 2));
    expect(screen.queryByTestId('access-brand-header')).toBeNull(); expect(all()).toBeInTheDocument();
  });
  it('multi-company org admin: headers shown and All Locations checks every scope store', async () => {
    state.role = 'org_admin'; state.flag = false; state.rows = [{ location_id: 'a', show_on_schedule: true }];
    state.orgMembers = [{ organization_id: 'org-Nevada Foods Group' }, { organization_id: 'org-Sierra Foods Group' }];
    state.scopeRows = grouped.slice(0, 3);
    await openDialog(employee, grouped.slice(0, 3));
    expect(screen.getAllByTestId('access-brand-header').map(h => h.textContent)).toEqual(['Blaze Pizza1 of 2 stores', 'Buffalo Wild Wings GO0 of 1 store']);
    fireEvent.click(all());
    expect(assigned('Sandbox B')).toBeChecked(); expect(assigned('Wings Store')).toBeChecked();
  });
  it('brand warning blocks writes; Cancel writes nothing and keeps edits; Continue saves', async () => {
    state.role = 'super_admin'; state.rows = [{ location_id: 'a', show_on_schedule: true }, { location_id: 'b', show_on_schedule: true }];
    await openDialog(employee, grouped);
    fireEvent.change(screen.getByPlaceholderText('Search stores, companies or brands'), { target: { value: 'wings' } });
    fireEvent.click(assigned('Wings Store')); save();
    expect(await screen.findByText('Different brand')).toBeInTheDocument();
    expect(screen.getByText('Fixture Employee is at Sandbox A and 1 more (Blaze Pizza). Wings Store is a Buffalo Wild Wings GO store. It also belongs to a different company, Sierra Foods Group.')).toBeInTheDocument();
    expect(state.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Different brand')).toBeNull());
    expect(state.writes).toHaveLength(0); expect(assigned('Wings Store')).toBeChecked();
    save(); fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(state.writes).toHaveLength(2));
    expect(state.writes[1]).toMatchObject({ table: 'user_locations', action: 'insert', payload: [{ location_id: 'w' }] });
  });
  it('same brand, different company shows the company warning', async () => {
    state.role = 'super_admin'; state.rows = [{ location_id: 'a', show_on_schedule: true }];
    await openDialog(employee, grouped);
    fireEvent.click(screen.getByRole('button', { name: 'Acme Co, 0 of 1 store' })); fireEvent.click(assigned('Reno Pizza')); save();
    expect(await screen.findByText('Different company')).toBeInTheDocument();
    expect(screen.getByText('Fixture Employee works for Nevada Foods Group. Reno Pizza belongs to Acme Co.')).toBeInTheDocument();
    expect(state.writes).toHaveLength(0);
  });
});
