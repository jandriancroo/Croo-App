import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clearStrayPointerLock, clearStrayPointerLockSoon, installStrayPointerLockGuard } from './startupSequence';

const open = (role: string) => {
  const d = document.createElement('div');
  d.setAttribute('role', role);
  d.setAttribute('data-state', 'open');
  document.body.appendChild(d);
  return d;
};

describe('stray body pointer-events guard', () => {
  beforeEach(() => { document.body.innerHTML = ''; document.body.style.pointerEvents = ''; });
  afterEach(() => vi.useRealTimers());

  it('clears a leftover lock when nothing modal is open', () => {
    document.body.style.pointerEvents = 'none';
    expect(clearStrayPointerLock()).toBe(true);
    expect(document.body.style.pointerEvents).toBe('');
  });

  it.each(['dialog', 'alertdialog', 'menu', 'listbox'])('keeps the lock while a %s is open', (role) => {
    open(role);
    document.body.style.pointerEvents = 'none';
    expect(clearStrayPointerLock()).toBe(false);
    expect(document.body.style.pointerEvents).toBe('none');
  });

  it('clears once the dialog closes (closed data-state no longer counts)', () => {
    const d = open('dialog');
    document.body.style.pointerEvents = 'none';
    expect(clearStrayPointerLock()).toBe(false);
    d.setAttribute('data-state', 'closed');
    expect(clearStrayPointerLock()).toBe(true);
  });

  it('re-checks when the app comes back to the foreground and reports the clear', () => {
    vi.useFakeTimers();
    const cleared: string[] = [];
    const stop = installStrayPointerLockGuard({ onCleared: (t) => cleared.push(t) });
    // set without a later body mutation reaching the observer (jsdom MO is async; we only test the visible path)
    document.body.style.pointerEvents = 'none';
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(350);
    expect(document.body.style.pointerEvents).toBe('');
    expect(cleared).toContain('visible');
    stop();
  });

  it('route change re-check clears and reports through the installed listener', () => {
    vi.useFakeTimers();
    const cleared: string[] = [];
    const stop = installStrayPointerLockGuard({ onCleared: (t) => cleared.push(t) });
    document.body.style.pointerEvents = 'none';
    clearStrayPointerLockSoon('route');
    vi.advanceTimersByTime(350);
    expect(document.body.style.pointerEvents).toBe('');
    expect(cleared).toContain('route');
    stop();
  });

  it('route re-check leaves a real open dialog alone', () => {
    vi.useFakeTimers();
    open('dialog');
    document.body.style.pointerEvents = 'none';
    clearStrayPointerLockSoon('route');
    vi.advanceTimersByTime(350);
    expect(document.body.style.pointerEvents).toBe('none');
  });
});
