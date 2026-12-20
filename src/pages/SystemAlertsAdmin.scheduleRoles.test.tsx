import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// System Alerts admin: role scoping, page picker and scheduling (0170).
const state = vi.hoisted(() => ({
  alerts: [] as any[],
  inserts: [] as any[],
  updates: [] as any[],
}));

vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isSuperAdmin: true, loading: false }) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'super-1' } }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/components/system-alerts/SystemAlertDialog', () => ({ SystemAlertDialog: () => null, SystemAlertHeroMedia: () => null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const q: any = {
        select: () => q, order: () => q, eq: () => q,
        insert: (row: any) => { state.inserts.push(row); return q; },
        update: (row: any) => { state.updates.push(row); return q; },
        single: async () => ({ data: {}, error: null }),
        then: (resolve: any) => {
          if (table === 'locations') return resolve({ data: [
            { id: 'geo', name: 'Georgetown', is_active: true, organizations: { name: 'Shayliya One LLC' } },
            { id: 'hem', name: 'Hemet', is_active: true, organizations: { name: 'Jo Pizza LLC' } },
            { id: 'mul', name: 'Mullica Hill', is_active: true, organizations: { name: 'Fun Fresh Fruits, LLC' } },
            { id: 'hay', name: 'Hayward', is_active: true, organizations: { name: "Coop's Pizza LLC" } },
          ], error: null });
          return resolve({ data: state.alerts, error: null });
        },
      };
      return q;
    },
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
  },
}));

import SystemAlertsAdmin from './SystemAlertsAdmin';
import { toast } from 'sonner';

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><SystemAlertsAdmin /></MemoryRouter></QueryClientProvider>);
};

async function pick(comboboxName: string | null, optionText: string, index = 0) {
  const boxes = comboboxName ? [screen.getByRole('combobox', { name: comboboxName })] : screen.getAllByRole('combobox');
  const box = comboboxName ? boxes[0] : boxes[index];
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  const option = await screen.findByRole('option', { name: optionText });
  fireEvent.click(option);
}

const base = { body: 'Body', kind: 'system', status: 'draft', action_kind: 'none', action_label: 'Got it', action_value: null, video_url: null, hero_media_path: null, hero_media_type: null, created_by: 'super-1', created_at: '2026-12-19T00:00:00Z', published_at: null, location_ids: null, min_role: null, scheduled_for: null };
const future = new Date(Date.now() + 3 * 86400000).toISOString();
const past = new Date(Date.now() - 3 * 86400000).toISOString();

beforeEach(() => {
  state.inserts = []; state.updates = [];
  state.alerts = [
    { ...base, id: 'd1', title: 'PIN draft', audience: 'all', action_kind: 'link', action_label: 'View My PIN', action_value: '/my-profile' },
    { ...base, id: 'd2', title: 'Custom link draft', audience: 'all', action_kind: 'link', action_value: 'https://croohq.com/help' },
    { ...base, id: 'd3', title: 'Managers draft', audience: 'all', min_role: 'manager', location_ids: ['geo', 'hem'] },
    { ...base, id: 's1', title: 'Scheduled alert', audience: 'all', status: 'published', scheduled_for: future, published_at: future, min_role: 'admin' },
    { ...base, id: 'p1', title: 'Live alert', audience: 'all', status: 'published', scheduled_for: past, published_at: past },
  ];
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const card = (title: string) => screen.getByText(title).closest('article')!;
async function newEveryone() {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
  await pick(null, 'Everyone', 1);
}

describe('System Alerts admin — role scoping', () => {
  it('shows the role + location scope on cards', async () => {
    renderPage();
    await screen.findByText('Managers draft');
    expect(within(card('Managers draft')).getByText(/Managers & up · Georgetown, Hemet/)).toBeInTheDocument();
    expect(within(card('Scheduled alert')).getByText(/Admins & Owners · All locations/)).toBeInTheDocument();
    expect(within(card('PIN draft')).getByText(/Everyone · All locations/)).toBeInTheDocument();
  });

  it('Roles picker appears only for Everyone and saves min_role', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    expect(screen.queryByTestId('alert-roles')).toBeNull(); // Only me (test)
    await pick(null, 'Everyone', 1);
    expect(await screen.findByTestId('alert-roles')).toBeInTheDocument();
    await pick('Roles', 'Managers & up');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Managers only' } });
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0]).toMatchObject({ audience: 'all', min_role: 'manager', scheduled_for: null });
  });

  it('editing a role-scoped draft restores its role', async () => {
    renderPage();
    await screen.findByText('Managers draft');
    fireEvent.click(within(card('Managers draft')).getByRole('button', { name: /Edit/ }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Roles' })).toHaveTextContent('Managers & up'));
  });
});

describe('System Alerts admin — page picker', () => {
  it('pre-selects a listed page on an existing draft', async () => {
    renderPage();
    await screen.findByText('PIN draft');
    fireEvent.click(within(card('PIN draft')).getByRole('button', { name: /Edit/ }));
    const picker = await screen.findByTestId('alert-page-picker');
    expect(within(picker).getByRole('combobox', { name: 'Page or secure link' })).toHaveTextContent('My Profile');
    expect(within(picker).queryByLabelText('Custom page or link')).toBeNull();
  });

  it('pre-selects Custom URL… for a link that is not a listed page', async () => {
    renderPage();
    await screen.findByText('Custom link draft');
    fireEvent.click(within(card('Custom link draft')).getByRole('button', { name: /Edit/ }));
    const picker = await screen.findByTestId('alert-page-picker');
    expect(within(picker).getByRole('combobox', { name: 'Page or secure link' })).toHaveTextContent('Custom URL…');
    expect(within(picker).getByLabelText('Custom page or link')).toHaveValue('https://croohq.com/help');
  });

  it('groups pages by access and saves the picked page path', async () => {
    await newEveryone();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Pick page' } });
    await pick(null, 'Open page or link', 4);
    const picker = await screen.findByTestId('alert-page-picker');
    fireEvent.keyDown(within(picker).getByRole('combobox', { name: 'Page or secure link' }), { key: 'ArrowDown' });
    for (const label of ['All employees', 'Shift managers & up', 'Managers & up', 'Admins & up', 'Org admins & owners']) {
      expect(await screen.findByText(label, { selector: '*' })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('option', { name: 'Schedule' }));
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0]).toMatchObject({ action_kind: 'link', action_value: '/schedule' });
  });

  it('warns when the page needs a higher role and offers a one-click fix', async () => {
    await newEveryone();
    await pick(null, 'Open page or link', 4);
    await pick('Page or secure link', 'Time Tracking');
    const warn = await screen.findByTestId('alert-page-mismatch');
    expect(warn).toHaveTextContent(/Time Tracking is only for managers & up/);
    fireEvent.click(within(warn).getByRole('button', { name: 'Limit to Managers & up' }));
    await waitFor(() => expect(screen.queryByTestId('alert-page-mismatch')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'Roles' })).toHaveTextContent('Managers & up');
  });
});

describe('System Alerts admin — scheduling', () => {
  it('saves a scheduled time on the draft as a UTC ISO string', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Later' } });
    await pick('When to send', 'Schedule for later');
    const d = new Date(Date.now() + 2 * 86400000); d.setSeconds(0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    fireEvent.change(screen.getByLabelText('Schedule date and time'), { target: { value: local } });
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0].scheduled_for).toBe(new Date(local).toISOString());
  });

  it('refuses Schedule for later with no time', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'No time' } });
    await pick('When to send', 'Schedule for later');
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Pick a date and time for the schedule.'));
    expect(state.inserts.length).toBe(0);
  });

  it('scheduled cards show Scheduled, the go-live time, Move to draft and Cancel', async () => {
    renderPage();
    await screen.findByText('Scheduled alert');
    const c = card('Scheduled alert');
    expect(within(c).getByText('Scheduled')).toBeInTheDocument();
    expect(within(c).getByText(/Goes live/)).toBeInTheDocument();
    expect(within(c).getByRole('button', { name: /Move to draft/ })).toBeInTheDocument();
    fireEvent.click(within(c).getByRole('button', { name: /Cancel/ }));
    await waitFor(() => expect(state.updates.length).toBe(1));
    expect(state.updates[0]).toMatchObject({ status: 'retired' });
  });

  it('Move to draft sets status back to draft', async () => {
    renderPage();
    await screen.findByText('Scheduled alert');
    fireEvent.click(within(card('Scheduled alert')).getByRole('button', { name: /Move to draft/ }));
    await waitFor(() => expect(state.updates.length).toBe(1));
    expect(state.updates[0]).toEqual({ status: 'draft' });
  });

  it('a published alert whose schedule passed looks live, with Retire and no Move to draft', async () => {
    renderPage();
    await screen.findByText('Live alert');
    const c = card('Live alert');
    expect(within(c).getByText('published')).toBeInTheDocument();
    expect(within(c).getByRole('button', { name: /Retire/ })).toBeInTheDocument();
    expect(within(c).queryByRole('button', { name: /Move to draft/ })).toBeNull();
  });

  it('ship confirm names who sees it and when it goes live', async () => {
    renderPage();
    await screen.findByText('Managers draft');
    fireEvent.click(within(card('Managers draft')).getByRole('button', { name: /Ship alert/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Managers & up assigned to Georgetown, Hemet will see this once, the next time they open Dash.');
  });

  it('Copy to draft keeps audience, locations and role but clears the schedule', async () => {
    renderPage();
    await screen.findByText('Scheduled alert');
    fireEvent.click(within(card('Scheduled alert')).getByRole('button', { name: /Copy to draft/ }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Roles' })).toHaveTextContent('Admins & Owners'));
    expect(screen.getByRole('combobox', { name: 'When to send' })).toHaveTextContent('Send when shipped');
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0]).toMatchObject({ audience: 'all', min_role: 'admin', scheduled_for: null });
  });
});
