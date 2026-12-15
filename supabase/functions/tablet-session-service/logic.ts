// Shared tablet mode: "Open app" from the punch clock. Pure request logic with injected I/O so it can be
// unit-tested from vitest (src/lib/tabletSessionService.test.ts). No Deno or network imports here.
//
// begin  (caller = the paired tablet's own device session JWT)
//   body { deviceId, deviceSecret, code }
//   1. caller is a punch-device user AND owns deviceId; device live (not revoked); device secret matches
//   2. tablet_session_check_code (SQL, service role): tablet mode on, not locked, code matches someone
//      assigned to THIS store, any role (0154; tablet device logins still refused), clocked in AT this store; 3 misses / 5 min per
//      device + store => 1-minute lock; every attempt logged without the code
//   3. mint a session for that employee (admin generateLink magiclink -> verifyOtp), record it in
//      tablet_sessions (pins auth.sessions.not_after to the expiry), return the tokens
// end    (caller = the employee's tablet-minted JWT)
//   body { tabletSessionId, reason }
//   tablet_session_end (marks it ended, deletes that auth session + refresh tokens), then admin
//   signOut(jwt, 'local') for the same session. The employee's other sessions (phone) are untouched.
//
// The code is never logged, stored, or echoed in any response or error.

export const TABLET_SESSION_TTL_SECONDS = 30 * 60;

export type Device = {
  id: string;
  auth_user_id: string | null;
  location_id: string | null;
  revoked_at: string | null;
  device_secret_hash: string | null;
};

export type MintedSession = { access_token: string; refresh_token: string; expires_at?: number | null };

export type BeginDeps = {
  /** Who is calling (from the bearer JWT). null = no / bad token. */
  getCaller: () => Promise<{ userId: string; isPunchDevice: boolean } | null>;
  getDevice: (deviceId: string) => Promise<Device | null>;
  sha256Hex: (s: string) => Promise<string>;
  checkCode: (deviceId: string, code: string) => Promise<Record<string, unknown> | null>;
  getUserEmail: (userId: string) => Promise<string | null>;
  mintSession: (email: string) => Promise<MintedSession | null>;
  recordSession: (a: { deviceId: string; userId: string; locationId: string; authSessionId: string | null; ttlSeconds: number }) =>
    Promise<{ id: string; expires_at: string } | null>;
  /** Revoke a freshly minted session that could not be recorded. */
  revokeMinted: (accessToken: string) => Promise<void>;
  /** Pre-check failures (bad device / secret) go to tablet_session_attempts too. Never the code. */
  logAttempt: (a: { deviceId: string | null; locationId: string | null; outcome: string }) => Promise<void>;
  log: (event: string, fields: Record<string, unknown>) => void;
};

export type Result = { status: number; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function timingSafeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The auth session id (session_id claim) inside a Supabase access token, or null. */
export function sessionIdFromAccessToken(token: string): string | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = JSON.parse(atob(b64));
    return typeof json?.session_id === 'string' && UUID.test(json.session_id) ? json.session_id : null;
  } catch {
    return null;
  }
}

const SAFE_MESSAGES: Record<string, string> = {
  miss: "That code didn't match.",
  locked: 'Too many tries. Wait a minute.',
  tablet_mode_off: 'Tablet mode is off for this store.',
  not_paired: 'This punch clock needs re-pairing. Ask a manager.',
  role_not_allowed: "This login can't open the app here.",
  not_clocked_in: 'Clock in first to open the app here.',
  error: "Couldn't open the app. Try again.",
};

function fail(status: number, code: string, extra: Record<string, unknown> = {}): Result {
  return { status, body: { status: code, message: SAFE_MESSAGES[code] ?? SAFE_MESSAGES.error, ...extra } };
}

export async function runBegin(body: Record<string, unknown> | null, deps: BeginDeps): Promise<Result> {
  const deviceId = typeof body?.deviceId === 'string' ? body.deviceId : '';
  const deviceSecret = typeof body?.deviceSecret === 'string' ? body.deviceSecret : '';
  const code = typeof body?.code === 'string' ? body.code : '';
  if (!UUID.test(deviceId) || !deviceSecret || !code || code.length > 12) {
    return fail(400, 'error');
  }

  const caller = await deps.getCaller();
  if (!caller || !caller.isPunchDevice) {
    deps.log('begin_rejected', { deviceId, reason: 'caller_not_device' });
    await deps.logAttempt({ deviceId, locationId: null, outcome: 'bad_device' });
    return fail(401, 'not_paired');
  }

  const device = await deps.getDevice(deviceId);
  if (!device || device.revoked_at || !device.location_id || device.auth_user_id !== caller.userId || !device.device_secret_hash) {
    deps.log('begin_rejected', { deviceId, reason: 'device' });
    await deps.logAttempt({ deviceId, locationId: device?.location_id ?? null, outcome: 'bad_device' });
    return fail(403, 'not_paired');
  }
  const presented = await deps.sha256Hex(deviceSecret);
  if (!timingSafeEqual(presented, device.device_secret_hash)) {
    deps.log('begin_rejected', { deviceId, reason: 'secret' });
    await deps.logAttempt({ deviceId, locationId: device.location_id, outcome: 'bad_device' });
    return fail(403, 'not_paired');
  }

  const r = await deps.checkCode(deviceId, code);
  const status = typeof r?.status === 'string' ? r.status : 'error';
  if (status !== 'ok') {
    deps.log('begin_refused', { deviceId, status });
    if (status === 'locked') {
      const n = Number(r?.retry_after_seconds);
      return fail(429, 'locked', { retry_after_seconds: Number.isFinite(n) && n > 0 ? Math.ceil(n) : 60 });
    }
    if (status === 'miss') return fail(401, 'miss');
    if (status === 'not_clocked_in') return fail(409, 'not_clocked_in');
    if (status === 'tablet_mode_off' || status === 'role_not_allowed' || status === 'not_paired') return fail(403, status);
    return fail(500, 'error');
  }

  const userId = typeof r?.user_id === 'string' ? r.user_id : '';
  const locationId = typeof r?.location_id === 'string' ? r.location_id : '';
  if (!UUID.test(userId) || locationId !== device.location_id) return fail(500, 'error');

  const email = await deps.getUserEmail(userId);
  if (!email) {
    deps.log('begin_failed', { deviceId, reason: 'no_email' });
    return fail(500, 'error');
  }
  const minted = await deps.mintSession(email);
  if (!minted?.access_token || !minted?.refresh_token) {
    deps.log('begin_failed', { deviceId, reason: 'mint' });
    return fail(500, 'error');
  }
  const authSessionId = sessionIdFromAccessToken(minted.access_token);
  const rec = await deps.recordSession({ deviceId, userId, locationId, authSessionId, ttlSeconds: TABLET_SESSION_TTL_SECONDS }).catch(() => null);
  if (!rec?.id) {
    await deps.revokeMinted(minted.access_token).catch(() => {});
    deps.log('begin_failed', { deviceId, reason: 'record' });
    return fail(500, 'error');
  }

  deps.log('begin_ok', { deviceId, tabletSessionId: rec.id });
  return {
    status: 200,
    body: {
      status: 'ok',
      userId,
      session: { access_token: minted.access_token, refresh_token: minted.refresh_token, expires_at: minted.expires_at ?? null },
      tabletSession: { id: rec.id, expiresAt: rec.expires_at, locationId, deviceId },
    },
  };
}

export type EndDeps = {
  getCaller: () => Promise<{ userId: string; isPunchDevice: boolean } | null>;
  endSession: (tabletSessionId: string, userId: string, reason: string) => Promise<boolean>;
  /** Server-side sign-out of the caller's own session (scope local). */
  signOutCaller: () => Promise<void>;
  log: (event: string, fields: Record<string, unknown>) => void;
};

export const END_REASONS = ['idle', 'exit', 'manual', 'expired', 'signed_out'] as const;

export async function runEnd(body: Record<string, unknown> | null, deps: EndDeps): Promise<Result> {
  const id = typeof body?.tabletSessionId === 'string' ? body.tabletSessionId : '';
  const reasonIn = typeof body?.reason === 'string' ? body.reason : '';
  const reason = (END_REASONS as readonly string[]).includes(reasonIn) ? reasonIn : 'signed_out';
  if (!UUID.test(id)) return { status: 400, body: { status: 'error' } };
  const caller = await deps.getCaller();
  if (!caller || caller.isPunchDevice) return { status: 401, body: { status: 'error' } };
  const ended = await deps.endSession(id, caller.userId, reason).catch(() => false);
  await deps.signOutCaller().catch(() => {});
  deps.log('end', { tabletSessionId: id, reason, ended });
  return { status: 200, body: { status: 'ok', ended } };
}
