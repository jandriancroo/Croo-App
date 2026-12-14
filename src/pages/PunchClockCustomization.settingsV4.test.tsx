import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import settingsSrc from './Settings.tsx?raw';
import PunchClockCustomization from './PunchClockCustomization';

// Punch clock settings v4: one merged theme list, per-row timing, instant saves.
type Op = { table: string; action: string; payload?: any; filters: [string, ...any[]][] };
const state = vi.hoisted(() => ({
  ops: [] as any[],
  toasts: [] as any[],
  settings: { id: 'set-1', punch_clock_background_url: 'b', birthday_events_enabled: true } as any,
  themes: [] as any[],
  failOn: null as null | ((op: any) => { data: any; error: any } | null),
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isAdmin: true, loading: false }) }));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles' }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => state.toasts.push(t) }) }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/components/duo/DuoPage', () => ({ DuoPage: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/components/PageTitle', () => ({ PageTitle: ({ children, action }: any) => <div><h1>{children}</h1>{action}</div> }));
vi.mock('@/components/ImageCropDialog', () => ({ ImageCropDialog: () => null }));
// The Tablet mode card is the tablet sign-in ship's own component; this page only places it at the top.
vi.mock('@/components/punchclock/TabletModeToggle', () => ({ TabletModeToggle: ({ locationId }: any) => <div data-testid="tablet-mode-toggle" data-location={locationId}>Tablet mode — Let clocked-in employees open the app from the punch clock without a separate login</div> }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const op: Op = { table, action: 'select', filters: [] };
      const run = () => {
        state.ops.push(op);
        const forced = state.failOn?.(op);
        if (forced) return forced;
        if (op.action === 'update' || op.action === 'delete') return { data: [{ id: 'x' }], error: null };
        if (op.action === 'insert') return { data: { id: 'new' }, error: null };
        if (table === 'location_settings') return { data: state.settings, error: null };
        if (table === 'locations') return { data: { name: 'Misty Ln' }, error: null };
        if (table === 'punch_clock_templates') {
          // overlap check has lt/gt filters -> no clashes
          if (op.filters.some((f) => f[0] === 'lt')) return { data: [], error: null };
          return { data: state.themes, error: null };
        }
        return { data: null, error: null };
      };
      const q: any = {
        select: () => q,
        update: (p: any) => { op.action = 'update'; op.payload = p; return q; },
        insert: (p: any) => { op.action = 'insert'; op.payload = p; return q; },
        delete: () => { op.action = 'delete'; return q; },
        maybeSingle: async () => run(),
        single: async () => run(),
        then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
      };
      for (const f of ['eq', 'neq', 'not', 'lt', 'gt', 'order']) q[f] = (...a: any[]) => { op.filters.push([f, ...a]); return q; };
      return q;
    },
    storage: { from: () => ({}) },
  },
}));

const theme = (id: string, name: string, start_at: string | null = null, end_at: string | null = null) => ({
  id, name, background_urls: ['https://example.invalid/' + id + '.jpg'], overlay_texts: ['hi'], text_color: '#FFFFFF',
  text_shadow: false, text_position: 'overlay', slide_duration: 10, start_at, end_at, is_active: true, created_at: '2026-01-01',
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/location/loc-1/punch-clock']}>
        <Routes><Route path="/location/:locationId/punch-clock" element={<PunchClockCustomization />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const writes = (table: string) => state.ops.filter((o) => o.table === table && o.action !== 'select');
const rowOf = (name: string) => screen.getByText(name).closest('[role="button"]') as HTMLElement;

beforeEach(() => {
  state.ops = []; state.toasts = []; state.failOn = null;
  state.settings = { id: 'set-1', punch_clock_background_url: 'b', birthday_events_enabled: true };
  state.themes = [
    theme('a', 'Nature & Random Facts'),
    theme('b', 'Historical & Wise Quotes'),
    theme('c', 'Holiday', '2027-01-05T08:00:00.000Z', '2027-01-09T07:59:00.000Z'),
  ];
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Punch clock settings v4', () => {
  it('is renamed to "Punch clock settings" on the page and in the Settings menu', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Punch clock settings' })).toBeInTheDocument();
    expect(screen.queryByText(/Punch Clock Customization/i)).toBeNull();
    expect(settingsSrc).toContain("'punch-clock': { title: 'Punch clock settings'");
    expect(settingsSrc).not.toMatch(/Customize Punch Clock/);
  });

  it('lays out Tablet mode, one Themes list, New theme, then Birthday Events — no tabs, no select section', async () => {
    renderPage();
    await screen.findByText('Holiday');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText('Select Theme')).toBeNull();
    expect(screen.queryByText('Manage Themes')).toBeNull();
    expect(screen.queryByRole('button', { name: /apply theme/i })).toBeNull();
    const tablet = screen.getByTestId('tablet-mode-toggle');
    expect(tablet).toHaveAttribute('data-location', 'loc-1');
    expect(tablet).toHaveTextContent('Let clocked-in employees open the app from the punch clock without a separate login');
    const themesTitle = screen.getByText('Themes');
    const newTheme = screen.getByRole('button', { name: /new theme/i });
    const birthday = screen.getByText('Birthday Events');
    const after = (x: Node, y: Node) => !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(tablet, themesTitle)).toBe(true);
    expect(after(rowOf('Holiday'), newTheme)).toBe(true);
    expect(after(newTheme, birthday)).toBe(true);
    expect(screen.getByText('Birthday messages override all themes when active')).toBeInTheDocument();
  });

  it('shows Active on the saved theme, never first-in-list, and writes nothing on open except reads', async () => {
    renderPage();
    await screen.findByText('Holiday');
    expect(within(rowOf('Historical & Wise Quotes')).getByTestId('active-badge')).toBeInTheDocument();
    expect(within(rowOf('Nature & Random Facts')).queryByTestId('active-badge')).toBeNull();
    expect(state.ops.filter((o) => o.action !== 'select')).toEqual([]);
  });

  it('tapping a row saves it as the store theme right away and moves the Active badge', async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(rowOf('Nature & Random Facts'));
    await waitFor(() => expect(within(rowOf('Nature & Random Facts')).getByTestId('active-badge')).toBeInTheDocument());
    const w = writes('location_settings');
    expect(w).toHaveLength(1);
    expect(w[0].payload).toMatchObject({ punch_clock_background_url: 'a' });
    expect(w[0].payload).not.toHaveProperty('birthday_events_enabled');
    expect(writes('punch_clock_templates')).toHaveLength(0);
    expect(state.toasts.at(-1).variant).toBeUndefined();
  });

  it('shows an error toast and keeps the old Active theme when the save fails or changes no row', async () => {
    state.failOn = (op) => (op.table === 'location_settings' && op.action === 'update' ? { data: null, error: { message: 'denied' } } : null);
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(rowOf('Nature & Random Facts'));
    await waitFor(() => expect(state.toasts.at(-1)?.variant).toBe('destructive'));
    expect(within(rowOf('Historical & Wise Quotes')).getByTestId('active-badge')).toBeInTheDocument();
    expect(state.toasts.some((t) => t.variant !== 'destructive')).toBe(false);

    state.toasts = [];
    state.failOn = (op) => (op.table === 'location_settings' && op.action === 'update' ? { data: [], error: null } : null);
    fireEvent.click(rowOf('Nature & Random Facts'));
    await waitFor(() => expect(state.toasts.at(-1)?.variant).toBe('destructive'));
    expect(within(rowOf('Nature & Random Facts')).queryByTestId('active-badge')).toBeNull();
  });

  it('labels a scheduled theme "Scheduled — Jan 5" in the store time zone', async () => {
    renderPage();
    await screen.findByText('Holiday');
    expect(within(rowOf('Holiday')).getByTestId('theme-details')).toHaveTextContent('Scheduled — Jan 5');
    expect(within(rowOf('Nature & Random Facts')).getByTestId('theme-details')).toHaveTextContent('Always Active');
  });

  it('tapping a scheduled row does not overwrite the saved theme', async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(rowOf('Holiday'));
    await waitFor(() => expect(state.toasts.length).toBe(1));
    expect(writes('location_settings')).toHaveLength(0);
  });

  it('Always Active on a row saves only that theme (clears its window), not the store theme', async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(within(rowOf('Holiday')).getByRole('button', { name: 'Always Active' }));
    await waitFor(() => expect(within(rowOf('Holiday')).getByTestId('theme-details')).toHaveTextContent('Always Active'));
    const w = writes('punch_clock_templates');
    expect(w).toHaveLength(1);
    expect(w[0].payload).toEqual({ start_at: null, end_at: null });
    expect(w[0].filters).toContainEqual(['eq', 'id', 'c']);
    expect(writes('location_settings')).toHaveLength(0);
  });

  it('Scheduled opens the start date picker; saving writes only that theme window in the store time zone', async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(within(rowOf('Holiday')).getByRole('button', { name: /scheduled/i }));
    const pop = await screen.findByTestId('schedule-popover');
    expect(within(pop).getByText(/start date/i)).toBeInTheDocument();
    expect(within(pop).getByText('January 2027')).toBeInTheDocument();
    expect(within(pop).getByTestId('schedule-start-label')).toHaveTextContent('Jan 5');
    fireEvent.click(within(pop).getByRole('gridcell', { name: '12' }));
    expect(within(pop).getByTestId('schedule-start-label')).toHaveTextContent('Jan 12');
    fireEvent.change(within(pop).getByLabelText('End date'), { target: { value: '2027-01-15' } });
    fireEvent.click(within(pop).getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => expect(writes('punch_clock_templates')).toHaveLength(1));
    expect(writes('punch_clock_templates')[0].payload).toEqual({ start_at: '2027-01-12T08:00:00.000Z', end_at: '2027-01-16T07:59:00.000Z' });
    expect(writes('location_settings')).toHaveLength(0);
    // overlap check ran against other scheduled themes at this store
    expect(state.ops.some((o) => o.table === 'punch_clock_templates' && o.filters.some((f: any[]) => f[0] === 'neq' && f[2] === 'c'))).toBe(true);
    await waitFor(() => expect(within(rowOf('Holiday')).getByTestId('theme-details')).toHaveTextContent('Scheduled — Jan 12'));
  });

  it("won't schedule the store's current theme (nothing to go back to)", async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(within(rowOf('Historical & Wise Quotes')).getByRole('button', { name: /scheduled/i }));
    await waitFor(() => expect(state.toasts.length).toBe(1));
    expect(screen.queryByTestId('schedule-popover')).toBeNull();
  });

  it('Birthday Events saves on its own, and reverts with an error toast when the save fails', async () => {
    renderPage();
    await screen.findByText('Holiday');
    const sw = screen.getByRole('switch', { name: /birthday events/i });
    fireEvent.click(sw);
    await waitFor(() => expect(writes('location_settings')).toHaveLength(1));
    const p = writes('location_settings')[0].payload;
    expect(p.birthday_events_enabled).toBe(false);
    expect(p).not.toHaveProperty('punch_clock_background_url');
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));

    state.failOn = (op) => (op.table === 'location_settings' && op.action === 'update' ? { data: null, error: { message: 'nope' } } : null);
    fireEvent.click(sw);
    await waitFor(() => expect(state.toasts.at(-1)?.variant).toBe('destructive'));
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('keeps the existing edit form fields in the edit dialog', async () => {
    renderPage();
    await screen.findByText('Holiday');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Holiday' }));
    expect(await screen.findByText('Edit Theme')).toBeInTheDocument();
    for (const t of ['Theme Name *', 'Text Color', 'Text Shadow Outline', 'Text Position', 'Slide Duration']) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.getByText(/Slides \(1\/10\)/)).toBeInTheDocument();
    expect(writes('punch_clock_templates')).toHaveLength(0);
  });
});
