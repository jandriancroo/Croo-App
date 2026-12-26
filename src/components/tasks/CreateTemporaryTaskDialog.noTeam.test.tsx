import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Team tab removed from Create Quick Task (Jordan, Dec 25 2026). Standard, Alarm and QR stay.
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'mgr-1', email: 'mgr@example.invalid' } }) }));
vi.mock('@/hooks/useLocation', () => ({
  useLocation: () => ({ currentLocation: { id: 'loc-1', name: 'Test Store', timezone: 'America/Los_Angeles' } }),
  useOptionalLocation: () => ({ currentLocation: { id: 'loc-1' } }),
}));
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles', timezoneLoading: false, formatStore: () => '' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => {
  const makeChain = () => {
    const result = Promise.resolve({ data: [], error: null });
    const chain: any = new Proxy(() => chain, {
      get(_t, prop) {
        if (prop === 'then') return result.then.bind(result);
        if (prop === 'catch') return result.catch.bind(result);
        if (prop === 'maybeSingle' || prop === 'single') return () => Promise.resolve({ data: null, error: null });
        return () => chain;
      },
      apply() { return chain; },
    });
    return chain;
  };
  return {
    supabase: {
      from: () => makeChain(),
      rpc: () => Promise.resolve({ data: null, error: null }),
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
      channel: () => { const ch: any = { on: () => ch, subscribe: () => ch }; return ch; },
      removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }) },
    },
  };
});

import { CreateTemporaryTaskDialog } from './CreateTemporaryTaskDialog';

beforeEach(() => {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
  (Element.prototype as any).hasPointerCapture = () => false;
});
afterEach(cleanup);

function renderDialog(initialTemplate?: any) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CreateTemporaryTaskDialog open onOpenChange={() => {}} onSuccess={() => {}} initialTemplate={initialTemplate} />
    </QueryClientProvider>,
  );
}

describe('CreateTemporaryTaskDialog task styles', () => {
  it('offers Standard, Alarm and QR but no Team option', async () => {
    renderDialog();
    expect(await screen.findByRole('button', { name: /standard/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /alarm/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^qr$/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^team$/i })).toBeNull();

    const grid = screen.getByRole('button', { name: /standard/i }).parentElement!;
    expect(grid.className).toContain('grid-cols-3');
    expect(grid.className).not.toContain('grid-cols-4');
    expect(grid.querySelectorAll('button').length).toBe(3);
  });

  it('keeps the other three styles working', async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: /alarm/i }));
    expect(screen.getByText(/recurring task with scheduled reminders/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^qr$/i }));
    expect(screen.getByText(/guest-scannable qr code/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /standard/i }));
    expect(screen.getByText(/one-time task that stays until completed/i)).toBeTruthy();
    expect(screen.queryByText(/all-day task list available on punch clock/i)).toBeNull();
  });

  it('opens a saved Team template as Standard instead of Team', async () => {
    renderDialog({ name: 'Old team list', task_style: 'team' });
    await screen.findByRole('button', { name: /standard/i });
    expect(screen.queryByRole('button', { name: /^team$/i })).toBeNull();
    expect(screen.getByText(/one-time task that stays until completed/i)).toBeTruthy();
    expect(screen.queryByText(/all-day task list available on punch clock/i)).toBeNull();
  });
});
