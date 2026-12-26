import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// System Alerts admin: optional location scoping (0168).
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

const base = { body: 'Body', kind: 'system', status: 'draft', action_kind: 'none', action_label: 'Got it', action_value: null, video_url: null, hero_media_path: null, hero_media_type: null, created_by: 'super-1', created_at: '2026-12-19T00:00:00Z', published_at: null };

beforeEach(() => {
  state.inserts = []; state.updates = [];
  state.alerts = [
    { ...base, id: 'a1', title: 'Scoped PIN', audience: 'all', location_ids: ['geo', 'hem', 'mul', 'sew-missing'] },
    { ...base, id: 'a2', title: 'Everyone old', audience: 'all', location_ids: null },
    { ...base, id: 'a3', title: 'Test alert', audience: 'super_admin', location_ids: null },
    { ...base, id: 'a4', title: 'Two stores', audience: 'all', location_ids: ['geo', 'hem'] },
  ];
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('System Alerts admin location scoping', () => {
  it('shows the location scope on each alert card', async () => {
    renderPage();
    await screen.findByText('Scoped PIN');
    const card = (title: string) => screen.getByText(title).closest('article')!;
    expect(within(card('Scoped PIN')).getByText(/Everyone · 4 locations/)).toBeInTheDocument();
    expect(within(card('Everyone old')).getByText(/Everyone · All locations/)).toBeInTheDocument();
    expect(within(card('Test alert')).getByText(/Only me \(test\)/)).toBeInTheDocument();
    expect(within(card('Two stores')).getByText(/Everyone · Georgetown, Hemet/)).toBeInTheDocument();
  });

  it('new alerts default to Only me (test) with no Locations picker', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    expect(screen.queryByTestId('alert-locations')).toBeNull();
  });

  it('Everyone + Specific locations saves the ticked stores', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'PIN Monday' } });
    await pick(null, 'Everyone', 1);
    const picker = await screen.findByTestId('alert-locations');
    expect(within(picker).getByRole('combobox', { name: 'Locations' })).toHaveTextContent('All locations');
    await pick('Locations', 'Specific locations');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Georgetown' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hemet' }));
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0]).toMatchObject({ title: 'PIN Monday', audience: 'all', location_ids: ['hem', 'geo'], created_by: 'super-1' });
  });

  it('Everyone + All locations saves location_ids NULL', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'All stores' } });
    await pick(null, 'Everyone', 1);
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(state.inserts.length).toBe(1));
    expect(state.inserts[0]).toMatchObject({ audience: 'all', location_ids: null });
  });

  it('Specific locations with nothing ticked is refused before saving', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New alert/ }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Nothing picked' } });
    await pick(null, 'Everyone', 1);
    await pick('Locations', 'Specific locations');
    fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Pick at least one location, or choose All locations.'));
    expect(state.inserts.length).toBe(0);
  });

  it('editing a scoped draft restores its ticked stores', async () => {
    renderPage();
    await screen.findByText('Two stores');
    const card = screen.getByText('Two stores').closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: /Edit/ }));
    const picker = await screen.findByTestId('alert-locations');
    expect(within(picker).getByRole('combobox', { name: 'Locations' })).toHaveTextContent('Specific locations');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Georgetown' })).toBeChecked());
    expect(screen.getByRole('checkbox', { name: 'Hemet' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Hayward' })).not.toBeChecked();
  });
});
