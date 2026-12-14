import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  session: null as any,
  invoke: vi.fn(),
  setSession: vi.fn(),
  signOut: vi.fn(),
  enterKioskMode: vi.fn(),
  updateStoredSession: vi.fn(),
  pairing: null as any,
  order: [] as string[],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.session } }),
      setSession: (t: any) => { h.order.push('setSession'); return h.setSession(t); },
      signOut: (o: any) => { h.order.push('signOut'); return h.signOut(o); },
    },
    functions: { invoke: (name: string, opts: any) => { h.order.push('invoke:' + opts?.body?.action); return h.invoke(name, opts); } },
  },
}));
vi.mock('@/lib/punchDevicePairing', () => ({
  getPairing: () => h.pairing,
  isPunchDeviceUser: (u: any) => u?.user_metadata?.is_punch_device === true,
  updateStoredSession: (s: any) => { h.order.push('saveDevice'); h.updateStoredSession(s); },
  enterKioskMode: (t: any) => { h.order.push('enterKiosk'); return h.enterKioskMode(t); },
  withTimeout: (p: Promise<any>) => p,
}));
vi.mock('@/utils/persistedQueryCache', () => ({ clearPersisted: vi.fn() }));

import { startTabletSession, endTabletSession, getTabletSession, TABLET_SESSION_KEY, employeeStorageKeysToClear, sessionKeysToClear } from './tabletSession';

const DEVICE_SESSION = { access_token: 'dev-a', refresh_token: 'dev-r', expires_at: 1, user: { id: 'dev-user', user_metadata: { is_punch_device: true } } };
const EMP_SESSION = { access_token: 'emp-a', refresh_token: 'emp-r', expires_at: 2, user: { id: 'ana', user_metadata: {} } };
const OK = {
  status: 'ok', userId: 'ana',
  session: { access_token: 'emp-a', refresh_token: 'emp-r', expires_at: 2 },
  tabletSession: { id: 'ts1', expiresAt: new Date(Date.now() + 1800_000).toISOString(), locationId: 'store1', deviceId: 'dev1' },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  h.order = [];
  h.pairing = { deviceId: 'dev1', deviceSecret: 'pds_secret', location: { id: 'store1', name: 'Store' }, session: {} };
  h.session = DEVICE_SESSION;
  h.invoke.mockReset().mockResolvedValue({ data: OK, error: null });
  h.setSession.mockReset().mockImplementation(async () => { h.session = EMP_SESSION; return { data: { session: EMP_SESSION }, error: null }; });
  h.signOut.mockReset().mockResolvedValue({ error: null });
  h.enterKioskMode.mockReset().mockResolvedValue(true);
  h.updateStoredSession.mockReset();
});

describe('endTabletSession (idle / Exit / manual logout cleanup)', () => {
  async function signedInAsEmployee() {
    await startTabletSession('4821');
    h.order = [];
    localStorage.setItem('croohq_punch_device_v1', '{"deviceId":"dev1","deviceSecret":"pds_secret"}');
    localStorage.setItem('croohq_punch_device_broken_v1', '0');
    localStorage.setItem('croohq_kiosk_daily_reload_v1', '2026-12-13');
    localStorage.setItem('punch-clock-day-mode', 'true');
    localStorage.setItem('sb-abc-auth-token', '{"access_token":"emp-a"}');
    localStorage.setItem('currentLocationId', 'store1');
    localStorage.setItem('currentLocationCache', '{"id":"store1"}');
    localStorage.setItem('dash-layout-ana', 'x');
    localStorage.setItem('unrelated-global-pref', 'keep');
    sessionStorage.setItem('draft-checklist', 'half done');
    sessionStorage.setItem('croohq_kiosk_exit_active_v1', '1');
  }

  for (const reason of ['idle', 'exit', 'manual'] as const) {
    it(reason + ': server end + revoke, local sign-out (scope local), caches + employee keys cleared, pairing kept, tablet session back, then PIN pad', async () => {
      await signedInAsEmployee();
      const clearQueryCache = vi.fn();
      const goToPunchClock = vi.fn(() => h.order.push('goPunchClock'));
      await endTabletSession(reason, { clearQueryCache, goToPunchClock });

      expect(h.order).toEqual(['invoke:end', 'signOut', 'enterKiosk', 'goPunchClock']);
      expect(h.invoke.mock.calls.at(-1)?.[1]).toMatchObject({ body: { action: 'end', tabletSessionId: 'ts1', reason }, headers: { Authorization: 'Bearer emp-a' } });
      expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' });
      expect(clearQueryCache).toHaveBeenCalled();
      // Employee leftovers gone
      for (const k of ['sb-abc-auth-token', 'currentLocationId', 'currentLocationCache', 'dash-layout-ana', TABLET_SESSION_KEY]) {
        expect(localStorage.getItem(k)).toBeNull();
      }
      expect(sessionStorage.getItem('draft-checklist')).toBeNull();
      // Tablet pairing + kiosk keys survive
      expect(localStorage.getItem('croohq_punch_device_v1')).toContain('pds_secret');
      expect(localStorage.getItem('croohq_punch_device_broken_v1')).toBe('0');
      expect(localStorage.getItem('croohq_kiosk_daily_reload_v1')).toBe('2026-12-13');
      expect(localStorage.getItem('punch-clock-day-mode')).toBe('true');
      expect(sessionStorage.getItem('croohq_kiosk_exit_active_v1')).toBe('1');
      expect(localStorage.getItem('unrelated-global-pref')).toBe('keep');
    });
  }

  it('never uses a global sign-out (the employee\'s phone login stays signed in)', async () => {
    await signedInAsEmployee();
    await endTabletSession('manual', { goToPunchClock: () => {} });
    for (const c of h.signOut.mock.calls) expect(c[0]).toEqual({ scope: 'local' });
  });

  it('two triggers at once (idle + Exit) run one cleanup', async () => {
    await signedInAsEmployee();
    const go = vi.fn();
    await Promise.all([endTabletSession('idle', { goToPunchClock: go }), endTabletSession('exit', { goToPunchClock: go })]);
    expect(h.invoke.mock.calls.filter((c) => c[1].body.action === 'end')).toHaveLength(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('server unreachable: still signs out locally, clears everything and returns to the punch clock (server expiry revokes it later)', async () => {
    await signedInAsEmployee();
    h.invoke.mockRejectedValueOnce(new Error('offline'));
    const go = vi.fn();
    await endTabletSession('idle', { goToPunchClock: go });
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(localStorage.getItem(TABLET_SESSION_KEY)).toBeNull();
    expect(go).toHaveBeenCalled();
  });
});

describe('storage key rules', () => {
  it('employee keys vs protected tablet keys', () => {
    const keys = ['croohq_punch_device_v1', 'croohq_kiosk_exit_until_v1', 'punch-clock-day-mode', 'sb-x-auth-token', 'currentLocationId', 'foo-ana-bar', 'other'];
    expect(employeeStorageKeysToClear(keys, 'ana').sort()).toEqual(['currentLocationId', 'foo-ana-bar', 'sb-x-auth-token']);
    expect(sessionKeysToClear(['croohq_kiosk_exit_active_v1', 'x', 'y'])).toEqual(['x', 'y']);
  });
});
