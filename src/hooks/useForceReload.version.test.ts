import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/lib/universalUpdate', () => ({ subscribeUniversalUpdate: () => () => {} }));

import { shouldReloadForVersion } from './useForceReload';
import { isNativeShell } from '@/utils/nativeShell';

describe('outdated check uses the live /version.json only', () => {
  it('reloads when croohq.com serves a newer build', () => {
    expect(shouldReloadForVersion('26.12.15.1157', '26.12.15.1204', null)).toBe(true);
  });
  it('does not reload when current or newer', () => {
    expect(shouldReloadForVersion('26.12.15.1204', '26.12.15.1204', null)).toBe(false);
    expect(shouldReloadForVersion('26.12.15.1210', '26.12.15.1204', null)).toBe(false);
  });
  it('numeric compare (1016 vs 929)', () => {
    expect(shouldReloadForVersion('26.12.15.929', '26.12.15.1016', null)).toBe(true);
  });
  it('no server answer (offline / dev) never reloads', () => {
    expect(shouldReloadForVersion('26.12.15.1157', null, null)).toBe(false);
    expect(shouldReloadForVersion('unknown', '26.12.15.1204', null)).toBe(false);
  });
  it('one reload per published version: still behind after reloading for it = no loop', () => {
    expect(shouldReloadForVersion('26.12.15.1157', '26.12.15.1204', '26.12.15.1204')).toBe(false);
    // a later publish gets its own single try
    expect(shouldReloadForVersion('26.12.15.1157', '26.12.15.1300', '26.12.15.1204')).toBe(true);
  });
});

describe('isNativeShell', () => {
  afterEach(() => { delete (window as any).Capacitor; });
  it('false in a normal browser / PWA', () => {
    expect(isNativeShell()).toBe(false);
  });
  it('true in the Capacitor iPhone app', () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    expect(isNativeShell()).toBe(true);
  });
});
