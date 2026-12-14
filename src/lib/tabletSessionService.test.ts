import { describe, expect, it, vi } from 'vitest';
import {
  runBegin, runEnd, sessionIdFromAccessToken, TABLET_SESSION_TTL_SECONDS,
  type BeginDeps, type EndDeps,
} from '../../supabase/functions/tablet-session-service/logic';

const DEV = '50000000-0000-4000-8000-000000000001';
const DEV_USER = '20000000-0000-4000-8000-000000000001';
const STORE = '10000000-0000-4000-8000-000000000001';
const ANA = '40000000-0000-4000-8000-000000000001';
const SESSION_ID = '60000000-0000-4000-8000-000000000001';
const CODE = '4821';

const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ACCESS = 'h.' + b64url({ sub: ANA, session_id: SESSION_ID }) + '.s';

function deps(over: Partial<BeginDeps> = {}) {
  const logs: unknown[] = [];
  const attempts: unknown[] = [];
  const d: BeginDeps & { logs: unknown[]; attempts: unknown[] } = {
    logs,
    attempts,
    getCaller: vi.fn(async () => ({ userId: DEV_USER, isPunchDevice: true })),
    getDevice: vi.fn(async () => ({ id: DEV, auth_user_id: DEV_USER, location_id: STORE, revoked_at: null, device_secret_hash: 'hash:secret' })),
    sha256Hex: vi.fn(async (s: string) => 'hash:' + s),
    checkCode: vi.fn(async () => ({ status: 'ok', user_id: ANA, location_id: STORE })),
    getUserEmail: vi.fn(async () => 'ana@example.com'),
    mintSession: vi.fn(async () => ({ access_token: ACCESS, refresh_token: 'r1', expires_at: 123 })),
    recordSession: vi.fn(async () => ({ id: '70000000-0000-4000-8000-000000000001', expires_at: '2026-12-14T06:00:00Z' })),
    revokeMinted: vi.fn(async () => {}),
    logAttempt: vi.fn(async (a) => { attempts.push(a); }),
    log: vi.fn((e, f) => { logs.push([e, f]); }),
    ...over,
  };
  return d;
}
const body = (over: Record<string, unknown> = {}) => ({ deviceId: DEV, deviceSecret: 'secret', code: CODE, ...over });

describe('tablet-session-service begin: checks before any session is minted', () => {
  it('happy path: checks the device, then the code at the device store, mints, records (with the auth session id + 30 min TTL), returns tokens', async () => {
    const d = deps();
    const r = await runBegin(body(), d);
    expect(r.status).toBe(200);
    expect(d.checkCode).toHaveBeenCalledWith(DEV, CODE);
    expect(d.recordSession).toHaveBeenCalledWith({ deviceId: DEV, userId: ANA, locationId: STORE, authSessionId: SESSION_ID, ttlSeconds: TABLET_SESSION_TTL_SECONDS });
    expect(TABLET_SESSION_TTL_SECONDS).toBe(1800);
    expect(r.body).toMatchObject({ status: 'ok', userId: ANA, session: { access_token: ACCESS, refresh_token: 'r1' }, tabletSession: { locationId: STORE, deviceId: DEV } });
  });

  it('caller must be the paired device itself (a human JWT or no JWT is refused)', async () => {
    for (const caller of [null, { userId: ANA, isPunchDevice: false }]) {
      const d = deps({ getCaller: vi.fn(async () => caller) });
      const r = await runBegin(body(), d);
      expect(r.status).toBe(401);
      expect(d.checkCode).not.toHaveBeenCalled();
      expect(d.mintSession).not.toHaveBeenCalled();
    }
  });

  it('device must be live, owned by the caller, with a matching device secret', async () => {
    const cases: Partial<BeginDeps>[] = [
      { getDevice: vi.fn(async () => null) },
      { getDevice: vi.fn(async () => ({ id: DEV, auth_user_id: DEV_USER, location_id: STORE, revoked_at: '2026-01-01', device_secret_hash: 'hash:secret' })) },
      { getDevice: vi.fn(async () => ({ id: DEV, auth_user_id: 'someone-else', location_id: STORE, revoked_at: null, device_secret_hash: 'hash:secret' })) },
      { getDevice: vi.fn(async () => ({ id: DEV, auth_user_id: DEV_USER, location_id: STORE, revoked_at: null, device_secret_hash: null })) },
      { sha256Hex: vi.fn(async () => 'hash:wrong!') },
    ];
    for (const c of cases) {
      const d = deps(c);
      const r = await runBegin(body(), d);
      expect(r.status).toBe(403);
      expect(r.body.status).toBe('not_paired');
      expect(d.checkCode).not.toHaveBeenCalled();
      expect(d.mintSession).not.toHaveBeenCalled();
      expect(d.attempts).toEqual([{ deviceId: DEV, locationId: expect.anything(), outcome: 'bad_device' }].map((a) => ({ ...a, locationId: (d.attempts[0] as any).locationId })));
    }
  });

  it('store scope / clocked-in / role / tablet mode / lock results from the server never mint a session', async () => {
    const map: [Record<string, unknown>, number, string][] = [
      [{ status: 'miss' }, 401, 'miss'],
      [{ status: 'not_clocked_in' }, 409, 'not_clocked_in'],
      [{ status: 'role_not_allowed' }, 403, 'role_not_allowed'],
      [{ status: 'tablet_mode_off' }, 403, 'tablet_mode_off'],
      [{ status: 'not_paired' }, 403, 'not_paired'],
      [{ status: 'locked', retry_after_seconds: 42 }, 429, 'locked'],
    ];
    for (const [res, http, st] of map) {
      const d = deps({ checkCode: vi.fn(async () => res) });
      const r = await runBegin(body(), d);
      expect(r.status).toBe(http);
      expect(r.body.status).toBe(st);
      expect(d.mintSession).not.toHaveBeenCalled();
      expect(d.recordSession).not.toHaveBeenCalled();
    }
    const locked = await runBegin(body(), deps({ checkCode: vi.fn(async () => ({ status: 'locked', retry_after_seconds: 42 })) }));
    expect(locked.body.retry_after_seconds).toBe(42);
  });

  it('a server answer for a different store than the device is refused (defense in depth)', async () => {
    const d = deps({ checkCode: vi.fn(async () => ({ status: 'ok', user_id: ANA, location_id: '10000000-0000-4000-8000-000000000999' })) });
    const r = await runBegin(body(), d);
    expect(r.status).toBe(500);
    expect(d.mintSession).not.toHaveBeenCalled();
  });

  it('if the session cannot be recorded it is revoked right away and nothing is returned', async () => {
    const d = deps({ recordSession: vi.fn(async () => null) });
    const r = await runBegin(body(), d);
    expect(r.status).toBe(500);
    expect(d.revokeMinted).toHaveBeenCalledWith(ACCESS);
    expect(JSON.stringify(r.body)).not.toContain(ACCESS);
  });

  it('bad input is rejected without calling anything', async () => {
    for (const b of [null, body({ deviceId: 'x' }), body({ deviceSecret: '' }), body({ code: '' }), body({ code: '1'.repeat(13) })]) {
      const d = deps();
      expect((await runBegin(b as any, d)).status).toBe(400);
      expect(d.getCaller).not.toHaveBeenCalled();
    }
  });

  it('the punch code never appears in any log line, attempt row or response (success or failure)', async () => {
    const all: string[] = [];
    for (const over of [{}, { checkCode: vi.fn(async () => ({ status: 'miss' })) }, { sha256Hex: vi.fn(async () => 'nope') }, { recordSession: vi.fn(async () => null) }] as Partial<BeginDeps>[]) {
      const d = deps(over);
      const r = await runBegin(body(), d);
      all.push(JSON.stringify(d.logs), JSON.stringify(d.attempts), JSON.stringify(r.body));
    }
    for (const s of all) expect(s).not.toContain(CODE);
  });
});

describe('tablet-session-service end', () => {
  const endDeps = (over: Partial<EndDeps> = {}) => ({
    getCaller: vi.fn(async () => ({ userId: ANA, isPunchDevice: false })),
    endSession: vi.fn(async () => true),
    signOutCaller: vi.fn(async () => {}),
    log: vi.fn(),
    ...over,
  });
  const TS = '70000000-0000-4000-8000-000000000001';

  it('ends the caller\'s own tablet session on the server and signs that session out', async () => {
    const d = endDeps();
    const r = await runEnd({ tabletSessionId: TS, reason: 'idle' }, d);
    expect(r).toEqual({ status: 200, body: { status: 'ok', ended: true } });
    expect(d.endSession).toHaveBeenCalledWith(TS, ANA, 'idle');
    expect(d.signOutCaller).toHaveBeenCalled();
  });

  it('unknown reasons become signed_out; a device or anonymous caller cannot end sessions', async () => {
    const d = endDeps();
    await runEnd({ tabletSessionId: TS, reason: 'whatever' }, d);
    expect(d.endSession).toHaveBeenCalledWith(TS, ANA, 'signed_out');
    for (const caller of [null, { userId: DEV_USER, isPunchDevice: true }]) {
      const d2 = endDeps({ getCaller: vi.fn(async () => caller) });
      expect((await runEnd({ tabletSessionId: TS, reason: 'exit' }, d2)).status).toBe(401);
      expect(d2.endSession).not.toHaveBeenCalled();
    }
  });
});

describe('sessionIdFromAccessToken', () => {
  it('reads session_id from the JWT payload, else null', () => {
    expect(sessionIdFromAccessToken(ACCESS)).toBe(SESSION_ID);
    expect(sessionIdFromAccessToken('garbage')).toBeNull();
    expect(sessionIdFromAccessToken('a.' + b64url({ session_id: 'not-a-uuid' }) + '.c')).toBeNull();
  });
});
