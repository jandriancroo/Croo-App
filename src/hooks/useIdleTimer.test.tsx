import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, render, fireEvent } from '@testing-library/react';
import { useIdleTimer, IDLE_RESET_EVENTS } from './useIdleTimer';
import { TABLET_IDLE_MS } from '@/lib/tabletMode';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('useIdleTimer (tablet session idle logout)', () => {
  it('fires once after 60 s with no interaction', () => {
    expect(TABLET_IDLE_MS).toBe(60_000);
    const onIdle = vi.fn();
    renderHook(() => useIdleTimer({ enabled: true, timeoutMs: TABLET_IDLE_MS, onIdle }));
    vi.advanceTimersByTime(59_999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('pointer, touch, key, scroll, wheel and input events each restart the 60 s', () => {
    for (const ev of ['pointerdown', 'touchstart', 'keydown', 'scroll', 'wheel', 'input', 'change'] as const) {
      expect(IDLE_RESET_EVENTS).toContain(ev);
      const onIdle = vi.fn();
      const { unmount } = renderHook(() => useIdleTimer({ enabled: true, timeoutMs: 60_000, onIdle }));
      vi.advanceTimersByTime(50_000);
      document.dispatchEvent(new Event(ev, { bubbles: true }));
      vi.advanceTimersByTime(50_000);
      expect(onIdle).not.toHaveBeenCalled();
      vi.advanceTimersByTime(10_000);
      expect(onIdle).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('typing inside a checklist / form field (deep in the page) counts as activity', () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleTimer({ enabled: true, timeoutMs: 60_000, onIdle }));
    const { getByRole } = render(<form><div><input aria-label="Temp" /></div></form>);
    vi.advanceTimersByTime(55_000);
    fireEvent.input(getByRole('textbox'), { target: { value: '41' } });
    vi.advanceTimersByTime(55_000);
    fireEvent.keyDown(getByRole('textbox'), { key: '1' });
    vi.advanceTimersByTime(55_000);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('disabled = no timer at all (every normal, non-tablet session)', () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleTimer({ enabled: false, timeoutMs: 60_000, onIdle }));
    vi.advanceTimersByTime(10 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});
