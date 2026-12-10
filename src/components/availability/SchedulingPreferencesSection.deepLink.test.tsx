import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const loc = vi.hoisted(() => ({ currentLocation: { id: 'loc1' } })); // stable, like the real context
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => loc }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: {} }) }));
vi.mock('@/hooks/useTemporaryAvailability', () => ({
  useTemporaryAvailabilityBlocks: () => ({ blocks: [], unavailable: false, loading: false, saving: false, error: null, saveBlock: vi.fn(), deleteBlock: vi.fn() }),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toastMock }));
const updateResult = vi.hoisted(() => ({ rows: [] as any[] }));
vi.mock('@/integrations/supabase/client', () => {
  const rows: Record<string, any[]> = {
    user_locations: [{ user_id: 'u1' }, { user_id: 'u2' }],
    profiles: [
      { id: 'u1', full_name: 'Aiden Pounds', profile_photo_url: null, min_weekly_hours: 10, max_weekly_hours: 25, weekly_availability: null },
      { id: 'u2', full_name: 'Krissy Christian', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null, weekly_availability: null },
    ],
  };
  const from = (table: string) => {
    const q: any = {};
    let isUpdate = false;
    for (const m of ['select', 'eq', 'in']) q[m] = () => q;
    q.update = () => { isUpdate = true; return q; };
    q.then = (resolve: any) => resolve({ data: isUpdate ? updateResult.rows : rows[table] ?? [], error: null });
    return q;
  };
  return { supabase: { from } };
});

import { SchedulingPreferencesSection, preferencesLink } from './SchedulingPreferencesSection';

let search = '';
function LocationProbe() { search = useLocation().search; return null; }
const renderAt = (url: string) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[url]}><SchedulingPreferencesSection /><LocationProbe /></MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); search = ''; });

describe('/availability?prefsUser=<id> deep link', () => {
  it('builds the link the schedule uses', () => {
    expect(preferencesLink('u1')).toBe('/availability?prefsUser=u1');
  });

  it('expands Scheduling Preferences and opens that person’s dialog (name, min/max, both tabs)', async () => {
    renderAt('/availability?prefsUser=u1');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Aiden Pounds');
    expect(screen.getByLabelText('Minimum')).toHaveValue(10);
    expect(screen.getByRole('tab', { name: 'Weekly availability' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Temporary availability/ })).toBeInTheDocument();
    await waitFor(() => expect(search).toBe('')); // param consumed so a refresh doesn't reopen it
  });

  it('ignores an id that is not on this store’s list, quietly', async () => {
    renderAt('/availability?prefsUser=someone-else');
    await screen.findByText('Scheduling Preferences');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(search).toBe(''));
  });

  it('no param: nothing opens', async () => {
    renderAt('/availability');
    await screen.findByText('Scheduling Preferences');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('saving min/max + weekly availability is honest about RLS', () => {
  it('0 rows updated (e.g. a Manager under self-or-admin profiles RLS) shows an error, not "Preferences saved"', async () => {
    updateResult.rows = [];
    toastMock.success.mockClear(); toastMock.error.mockClear();
    renderAt('/availability?prefsUser=u2');
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("You don't have permission to change this person's hours or weekly availability"));
    expect(toastMock.success).not.toHaveBeenCalled();
  });
  it('a real update still says "Preferences saved"', async () => {
    updateResult.rows = [{ id: 'u2' }];
    toastMock.success.mockClear(); toastMock.error.mockClear();
    renderAt('/availability?prefsUser=u2');
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Preferences saved'));
  });
});
