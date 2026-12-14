import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ user: null as any, loading: false, marker: null as any, end: vi.fn(), clear: vi.fn() }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: h.user, loading: h.loading }) }));
vi.mock('@/lib/punchDevicePairing', () => ({ isPunchDeviceUser: (u: any) => u?.user_metadata?.is_punch_device === true }));
vi.mock('@/lib/tabletSession', () => ({
  getTabletSession: () => h.marker,
  isTabletSessionExpired: (m: any) => Date.parse(m.expiresAt) <= Date.now(),
  isTabletSessionStarting: () => false,
  clearTabletSessionMarker: () => { h.clear(); h.marker = null; },
  endTabletSession: (reason: string, opts: any) => { h.end(reason, opts); return Promise.resolve(); },
}));

import { TabletSessionShell } from './TabletSessionShell';
import { exitButtonBottom, visibleDockHeight, EXIT_BUTTON_GAP_PX } from '@/lib/tabletMode';

const ANA = { id: 'ana', user_metadata: {} };
const DEVICE = { id: 'dev', user_metadata: { is_punch_device: true } };
const marker = (over: any = {}) => ({ id: 'ts1', userId: 'ana', locationId: 'store1', deviceId: 'dev1', startedAt: Date.now(), expiresAt: new Date(Date.now() + 1800_000).toISOString(), ...over });

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}><TabletSessionShell /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.user = null; h.loading = false; h.marker = null; h.end.mockReset(); h.clear.mockReset();
  document.body.innerHTML = '';
});

describe('Exit button placement', () => {
  it('sits just above the bottom nav bar when there is one; free-floating above the safe area otherwise', () => {
    expect(exitButtonBottom(72)).toBe((72 + EXIT_BUTTON_GAP_PX) + 'px');
    expect(exitButtonBottom(0)).toBe('calc(env(safe-area-inset-bottom, 0px) + 16px)');
    expect(exitButtonBottom(null)).toBe('calc(env(safe-area-inset-bottom, 0px) + 16px)');
  });

  it('reads the visible nav bar height; hidden or missing nav = 0', () => {
    expect(visibleDockHeight()).toBe(0);
    const nav = document.createElement('nav');
    nav.className = 'mobile-dock-container';
    nav.getBoundingClientRect = () => ({ height: 80 } as DOMRect);
    document.body.appendChild(nav);
    expect(visibleDockHeight()).toBe(80);
    nav.classList.add('hidden');
    expect(visibleDockHeight()).toBe(0);
  });
});

describe('TabletSessionShell', () => {
  it('normal sessions (no tablet marker): renders nothing and never logs anyone out', () => {
    h.user = ANA;
    renderAt('/dashboard');
    expect(screen.queryByTestId('exit-to-punch-clock')).toBeNull();
    expect(h.end).not.toHaveBeenCalled();
  });

  it('tablet session: floating Exit button on every page; tapping it ends the session as "exit"', () => {
    h.user = ANA; h.marker = marker();
    for (const p of ['/dashboard', '/tasks', '/schedule']) {
      const { unmount } = renderAt(p);
      expect(screen.getByTestId('exit-to-punch-clock')).toHaveTextContent('Exit to punch clock');
      unmount();
    }
    renderAt('/tasks');
    fireEvent.click(screen.getByTestId('exit-to-punch-clock'));
    expect(h.end).toHaveBeenCalledWith('exit', expect.objectContaining({ clearQueryCache: expect.any(Function) }));
  });

  it('Exit button floats above the nav bar when present, free otherwise', () => {
    h.user = ANA; h.marker = marker();
    const { unmount } = renderAt('/dashboard');
    expect(screen.getByTestId('exit-to-punch-clock').style.bottom).toContain('safe-area-inset-bottom');
    unmount();
    const nav = document.createElement('nav');
    nav.className = 'mobile-dock-container';
    nav.getBoundingClientRect = () => ({ height: 64 } as DOMRect);
    document.body.appendChild(nav);
    renderAt('/dashboard');
    expect(screen.getByTestId('exit-to-punch-clock').style.bottom).toBe('76px');
  });

  it('60 s idle ends the session as "idle"; activity resets it', () => {
    vi.useFakeTimers();
    try {
      h.user = ANA; h.marker = marker();
      renderAt('/dashboard');
      act(() => { vi.advanceTimersByTime(45_000); });
      act(() => { document.dispatchEvent(new Event('pointerdown')); });
      act(() => { vi.advanceTimersByTime(45_000); });
      expect(h.end).not.toHaveBeenCalledWith('idle', expect.anything());
      act(() => { vi.advanceTimersByTime(15_000); });
      expect(h.end).toHaveBeenCalledWith('idle', expect.anything());
    } finally { vi.useRealTimers(); }
  });

  it('going to /punch-clock during a tablet session ends it as "exit"', () => {
    h.user = ANA; h.marker = marker();
    renderAt('/punch-clock');
    expect(h.end).toHaveBeenCalledWith('exit', expect.anything());
  });

  it('expired session ends as "expired"', () => {
    h.user = ANA; h.marker = marker({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    renderAt('/dashboard');
    expect(h.end).toHaveBeenCalledWith('expired', expect.anything());
  });

  it('marker left over while the tablet is back on its device session: marker cleared, no logout call', () => {
    h.user = DEVICE; h.marker = marker();
    renderAt('/punch-clock');
    expect(h.clear).toHaveBeenCalled();
    expect(h.end).not.toHaveBeenCalled();
  });

  it('employee session gone (signed out elsewhere) or a different person: cleanup runs', () => {
    h.user = null; h.marker = marker();
    const { unmount } = renderAt('/dashboard');
    expect(h.end).toHaveBeenCalledWith('signed_out', expect.anything());
    unmount();
    h.end.mockReset();
    h.user = { id: 'bo', user_metadata: {} }; h.marker = marker();
    renderAt('/dashboard');
    expect(h.end).toHaveBeenCalledWith('signed_out', expect.anything());
    expect(screen.queryByTestId('exit-to-punch-clock')).toBeNull();
  });
});
