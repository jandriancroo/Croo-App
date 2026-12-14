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

describe('startTabletSession (Open app)', () => {
  it('saves the tablet session first, sends device id + secret + code, writes the marker, THEN installs the employee session', async () => {
    const r = await startTabletSession('4821');
    expect(r).toEqual({ status: 'ok', userId: 'ana' });
    expect(h.order).toEqual(['saveDevice', 'invoke:begin', 'setSession']);
    expect(h.invoke.mock.calls[0][1].body).toEqual({ action: 'begin', deviceId: 'dev1', deviceSecret: 'pds_secret', code: '4821' });
    expect(h.setSession).toHaveBeenCalledWith({ access_token: 'emp-a', refresh_token: 'emp-r' });
    expect(getTabletSession()).toMatchObject({ id: 'ts1', userId: 'ana', locationId: 'store1', deviceId: 'dev1' });
  });

  it('the code is never written to local or session storage', async () => {
    await startTabletSession('4821');
    const all = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(all).not.toContain('4821');
  });

  it('unpaired tablet or a non-device session: refused before calling the server', async () => {
    h.pairing = null;
    expect((await startTabletSession('4821')).status).toBe('refused');
    h.pairing = { deviceId: 'dev1', deviceSecret: 'pds_secret' };
    h.session = EMP_SESSION;
    expect((await startTabletSession('4821')).status).toBe('refused');
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('server lock / refusal: nothing installed, no marker', async () => {
    h.invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 429, json: async () => ({ status: 'locked', retry_after_seconds: 55, message: 'Too many tries. Wait a minute.' }) } } });
    expect(await startTabletSession('1111')).toEqual({ status: 'locked', retryAfterSeconds: 55, message: 'Too many tries. Wait a minute.' });
    h.invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 409, json: async () => ({ status: 'not_clocked_in', message: 'Clock in first to open the app here.' }) } } });
    expect(await startTabletSession('1111')).toEqual({ status: 'refused', reason: 'not_clocked_in', message: 'Clock in first to open the app here.' });
    expect(h.setSession).not.toHaveBeenCalled();
    expect(localStorage.getItem(TABLET_SESSION_KEY)).toBeNull();
  });

  it('if the employee session cannot be installed: ended on the server with its own token, marker cleared, tablet session restored', async () => {
    h.setSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'bad' } });
    const r = await startTabletSession('4821');
    expect(r.status).toBe('refused');
    const endCall = h.invoke.mock.calls.find((c) => c[1].body.action === 'end');
    expect(endCall?.[1]).toMatchObject({ body: { action: 'end', tabletSessionId: 'ts1' }, headers: { Authorization: 'Bearer emp-a' } });
    expect(localStorage.getItem(TABLET_SESSION_KEY)).toBeNull();
    expect(h.enterKioskMode).toHaveBeenCalled();
  });
});
