import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signOut: async () => ({ error: null }),
    },
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));
vi.mock('@/lib/punchDevicePairing', () => ({
  getPairing: () => null,
  isPunchDeviceUser: () => false,
  updateStoredSession: () => {},
  enterKioskMode: async () => true,
  withTimeout: (p: Promise<any>) => p,
}));
vi.mock('@/utils/persistedQueryCache', () => ({ clearPersisted: vi.fn() }));

import { endTabletSession } from './tabletSession';
import {
  PUNCH_EXIT_FADE_KEY,
  armPunchExitFadeIn,
  fadeOutToBlack,
  isPunchExitFadePending,
  revealAfterPunchExitFade,
} from './punchExitFade';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
  document.documentElement.style.backgroundColor = '';
  vi.useRealTimers();
});

describe('punch clock exit fade', () => {
  it('fadeOutToBlack puts a black cover over the app', async () => {
    await fadeOutToBlack();
    const c = document.getElementById('croohq-punch-exit-cover');
    expect(c).not.toBeNull();
    expect(c!.style.background).toBe('rgb(0, 0, 0)');
    expect(c!.style.opacity).toBe('1');
  });

  it('ending a tablet session fades to black and marks the next page for a fade-in', async () => {
    const replace = vi.fn();
    const orig = window.location;
    Object.defineProperty(window, 'location', { value: { ...orig, replace }, writable: true, configurable: true });
    try {
      await endTabletSession('exit');
    } finally {
      Object.defineProperty(window, 'location', { value: orig, writable: true, configurable: true });
    }
    expect(document.getElementById('croohq-punch-exit-cover')).not.toBeNull();
    expect(isPunchExitFadePending()).toBe(true);
    expect(replace).toHaveBeenCalledWith('/punch-clock');
  });

  it('the next page starts black, then reveals once the punch clock reports in', async () => {
    vi.useFakeTimers();
    sessionStorage.setItem(PUNCH_EXIT_FADE_KEY, String(Date.now()));
    expect(armPunchExitFadeIn()).toBe(true);
    expect(isPunchExitFadePending()).toBe(false);
    expect(document.getElementById('croohq-punch-exit-cover')).not.toBeNull();
    revealAfterPunchExitFade();
    await vi.runAllTimersAsync();
    expect(document.getElementById('croohq-punch-exit-cover')).toBeNull();
  });

  it('a normal page load does nothing', () => {
    expect(armPunchExitFadeIn()).toBe(false);
    revealAfterPunchExitFade();
    expect(document.getElementById('croohq-punch-exit-cover')).toBeNull();
  });
});
