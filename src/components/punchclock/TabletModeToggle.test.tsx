import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const state: { settings: any; perm: any; save: any; rpcCalls: any[] } = { settings: null, perm: null, save: null, rpcCalls: [] };
vi.mock('@/integrations/supabase/client', () => {
  const from = () => {
    const chain: any = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = () => Promise.resolve(state.settings);
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: (name: string, args: any) => {
        state.rpcCalls.push({ name, args });
        if (name === 'can_manage_tablet_mode') return Promise.resolve(state.perm);
        if (name === 'set_tablet_mode') return Promise.resolve(state.save(args));
        return Promise.resolve({ data: null, error: { message: 'unknown' } });
      },
    },
  };
});
const toastSpy = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastSpy }) }));

import { TabletModeToggle } from './TabletModeToggle';
import { tabletModeToggleView, TABLET_MODE_DESCRIPTION } from '@/lib/tabletMode';

beforeEach(() => {
  state.settings = { data: { tablet_mode_enabled: false }, error: null };
  state.perm = { data: true, error: null };
  state.save = (a: any) => ({ data: a._enabled, error: null });
  state.rpcCalls = [];
  toastSpy.mockClear();
});

const sw = () => screen.getByRole('switch', { name: 'Tablet mode' });

describe('tabletModeToggleView (toggle gating)', () => {
  it('disabled while loading, when unavailable, and for non org admins; enabled for org admins unless saving', () => {
    expect(tabletModeToggleView({ loading: true, available: true, canManage: true, saving: false }).disabled).toBe(true);
    expect(tabletModeToggleView({ loading: false, available: false, canManage: true, saving: false })).toEqual({ disabled: true, note: 'Not available yet on this store.' });
    expect(tabletModeToggleView({ loading: false, available: true, canManage: false, saving: false })).toEqual({ disabled: true, note: 'Only org admins can change this.' });
    expect(tabletModeToggleView({ loading: false, available: true, canManage: true, saving: false })).toEqual({ disabled: false, note: null });
    expect(tabletModeToggleView({ loading: false, available: true, canManage: true, saving: true }).disabled).toBe(true);
  });
});

describe('TabletModeToggle', () => {
  it('shows the agreed title + description and saves through set_tablet_mode for an org admin', async () => {
    render(<TabletModeToggle locationId="loc1" />);
    expect(screen.getByText('Tablet mode')).toBeInTheDocument();
    expect(screen.getByText(TABLET_MODE_DESCRIPTION)).toBeInTheDocument();
    await waitFor(() => expect(sw()).not.toBeDisabled());
    expect(sw()).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw());
    await waitFor(() => expect(sw()).toHaveAttribute('aria-checked', 'true'));
    expect(state.rpcCalls.find((c) => c.name === 'set_tablet_mode')?.args).toEqual({ _location_id: 'loc1', _enabled: true });
  });

  it('non org admin: switch is disabled with a note and never calls the save', async () => {
    state.perm = { data: false, error: null };
    state.settings = { data: { tablet_mode_enabled: true }, error: null };
    render(<TabletModeToggle locationId="loc1" />);
    await screen.findByText('Only org admins can change this.');
    expect(sw()).toBeDisabled();
    expect(sw()).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw());
    expect(state.rpcCalls.some((c) => c.name === 'set_tablet_mode')).toBe(false);
  });

  it('server refusal rolls the switch back and says only org admins can change it', async () => {
    state.save = () => ({ data: null, error: { message: 'Only org admins can change Tablet mode' } });
    render(<TabletModeToggle locationId="loc1" />);
    await waitFor(() => expect(sw()).not.toBeDisabled());
    fireEvent.click(sw());
    await waitFor(() => expect(toastSpy).toHaveBeenCalled());
    expect(sw()).toHaveAttribute('aria-checked', 'false');
    expect(toastSpy.mock.calls[0][0].description).toBe('Only org admins can change this.');
  });

  it('column not there yet (migration not applied): off and disabled', async () => {
    state.settings = { data: null, error: { message: 'column location_settings.tablet_mode_enabled does not exist' } };
    render(<TabletModeToggle locationId="loc1" />);
    await screen.findByText('Not available yet on this store.');
    expect(sw()).toBeDisabled();
    expect(sw()).toHaveAttribute('aria-checked', 'false');
  });
});
