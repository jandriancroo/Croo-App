import React from 'react';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Any supabase query chain resolves to empty data; rpc resolves to null.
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
      auth: { getSession: async () => ({ data: { session: null } }) },
    },
  };
});

import { ManagerDashboardOverlay } from './ManagerDashboardOverlay';

beforeEach(() => {
  localStorage.clear();
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(cleanup);

function renderOverlay(onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ManagerDashboardOverlay
        locationId="loc-1"
        timezone="America/Los_Angeles"
        onClose={onClose}
        isDayMode={true}
        onThemeChange={() => {}}
      />
    </QueryClientProvider>,
  );
  return onClose;
}

function swipeRight(el: Element) {
  fireEvent.touchStart(el, { touches: [{ clientX: 10, clientY: 100 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200, clientY: 100 }] });
}

// Team Tasks was removed from the manager dashboard (Jordan, Dec 25 2026).
describe('ManagerDashboardOverlay without Team Tasks', () => {
  it('does not show a Team Tasks button and renders without hook errors', async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: any[]) => {
      errors.push(args.map(String).join(' '));
    });
    renderOverlay();
    await screen.findByText(/no tasks today/i).catch(() => null);

    expect(screen.queryByRole('button', { name: /team tasks/i })).toBeNull();
    expect(screen.queryByText(/^team tasks$/i)).toBeNull();

    const hookErrors = errors.filter((e) => /#300|#310|fewer hooks|more hooks|Rendered fewer|Rendered more/i.test(e));
    expect(hookErrors).toEqual([]);
    spy.mockRestore();
  });

  it('swipe right still closes the dashboard', async () => {
    const onClose = renderOverlay();
    const overlay = await waitForOverlay();
    swipeRight(overlay);
    expect(onClose).toHaveBeenCalled();
  });
});

async function waitForOverlay() {
  await new Promise((r) => setTimeout(r, 0));
  return document.querySelector('.fixed.inset-0.z-\\[100\\]') ?? document.body.firstElementChild!;
}
