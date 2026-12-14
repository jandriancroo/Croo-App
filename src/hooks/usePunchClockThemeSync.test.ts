import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_EVENT_DEBOUNCE_MS, THEME_POLL_MS, usePunchClockThemeSync, type ThemeSyncClient } from './usePunchClockThemeSync';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

function fakeClient() {
  const handlers: { opts: any; cb: () => void }[] = [];
  let statusCb: ((s: string) => void) | undefined;
  const channel: any = {
    on: vi.fn((_type: string, opts: any, cb: () => void) => { handlers.push({ opts, cb }); return channel; }),
    subscribe: vi.fn((cb: (s: string) => void) => { statusCb = cb; return channel; }),
  };
  const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() } as unknown as ThemeSyncClient & { channel: any; removeChannel: any };
  return { client, channel, handlers, status: (s: string) => statusCb?.(s) };
}

describe('usePunchClockThemeSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('subscribes to both theme tables filtered to this store', () => {
    const f = fakeClient();
    renderHook(() => usePunchClockThemeSync('L1', vi.fn(), f.client));
    expect(f.client.channel).toHaveBeenCalledWith('punch-clock-theme:L1');
    expect(f.handlers.map((h) => [h.opts.table, h.opts.filter])).toEqual([
      ['location_settings', 'location_id=eq.L1'],
      ['punch_clock_templates', 'location_id=eq.L1'],
    ]);
  });

  it('a change event re-reads once (debounced), not per row', () => {
    const f = fakeClient();
    const refresh = vi.fn();
    renderHook(() => usePunchClockThemeSync('L1', refresh, f.client));
    f.handlers[0].cb(); f.handlers[1].cb(); f.handlers[1].cb();
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(THEME_EVENT_DEBOUNCE_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('polls every 60 s as a backup', () => {
    const f = fakeClient();
    const refresh = vi.fn();
    renderHook(() => usePunchClockThemeSync('L1', refresh, f.client));
    vi.advanceTimersByTime(THEME_POLL_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('re-reads right away after the socket reconnects, but not on the first connect', () => {
    const f = fakeClient();
    const refresh = vi.fn();
    renderHook(() => usePunchClockThemeSync('L1', refresh, f.client));
    f.status('SUBSCRIBED');
    expect(refresh).not.toHaveBeenCalled();
    f.status('CHANNEL_ERROR');
    f.status('SUBSCRIBED');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('re-reads when the screen becomes visible or the network comes back', () => {
    const f = fakeClient();
    const refresh = vi.fn();
    renderHook(() => usePunchClockThemeSync('L1', refresh, f.client));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('cleans up the channel, timers and listeners on unmount', () => {
    const f = fakeClient();
    const refresh = vi.fn();
    const { unmount } = renderHook(() => usePunchClockThemeSync('L1', refresh, f.client));
    f.handlers[0].cb();
    unmount();
    expect(f.client.removeChannel).toHaveBeenCalledWith(f.channel);
    vi.advanceTimersByTime(THEME_POLL_MS * 2);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    expect(refresh).not.toHaveBeenCalled();
  });

  it('moves to the new store and drops the old channel', () => {
    const f = fakeClient();
    const { rerender } = renderHook(({ loc }) => usePunchClockThemeSync(loc, vi.fn(), f.client), { initialProps: { loc: 'L1' } });
    rerender({ loc: 'L2' });
    expect(f.client.removeChannel).toHaveBeenCalledTimes(1);
    expect(f.client.channel).toHaveBeenLastCalledWith('punch-clock-theme:L2');
  });

  it('does nothing without a store', () => {
    const f = fakeClient();
    renderHook(() => usePunchClockThemeSync(undefined, vi.fn(), f.client));
    expect(f.client.channel).not.toHaveBeenCalled();
  });

  it('always calls the latest refresh without resubscribing', () => {
    const f = fakeClient();
    const a = vi.fn(); const b = vi.fn();
    const { rerender } = renderHook(({ r }) => usePunchClockThemeSync('L1', r, f.client), { initialProps: { r: a } });
    rerender({ r: b });
    vi.advanceTimersByTime(THEME_POLL_MS);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    expect(f.client.channel).toHaveBeenCalledTimes(1);
  });
});
