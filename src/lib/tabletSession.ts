/**
 * Shared tablet mode — the employee session swapped in on a paired punch clock tablet.
 *
 * Start (punch screen "Open app"): the tablet's device session is saved into the pairing blob, the
 * tablet-session-service edge function checks the tablet + code + clocked-in state server-side and
 * returns a short-lived session for that employee, a marker is written, then the session is
 * installed with supabase.auth.setSession.
 *
 * End (idle 60 s, Exit button, manual logout, expiry): the server ends + revokes that one session
 * (tablet_session_end + admin sign-out, scope local), the client signs out locally, clears the
 * React Query cache, the employee's storage keys and session storage, re-installs the tablet's own
 * device session from the pairing (durable device secret), and hard-reloads to /punch-clock so no
 * in-memory state survives.
 *
 * The pairing blob (croohq_punch_device_v1 + cookie) is never removed here. The punch code is held
 * only for the one request and never logged or stored.
 */
import { supabase } from '@/integrations/supabase/client';
import {
  enterKioskMode,
  getPairing,
  isPunchDeviceUser,
  updateStoredSession,
  withTimeout,
} from '@/lib/punchDevicePairing';
import { clearPersisted } from '@/utils/persistedQueryCache';
import { fadeOutToBlack, markPunchExitFade } from '@/lib/punchExitFade';

export const TABLET_SESSION_KEY = 'croohq_tablet_session_v1';

export type TabletSessionMarker = {
  id: string;
  userId: string;
  locationId: string;
  deviceId: string;
  startedAt: number;
  expiresAt: string;
};

export type EndReason = 'idle' | 'exit' | 'manual' | 'expired' | 'signed_out';

// ------------------------------------------------------------------ marker

export function getTabletSession(): TabletSessionMarker | null {
  try {
    const raw = localStorage.getItem(TABLET_SESSION_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw);
    if (m && typeof m.id === 'string' && typeof m.userId === 'string' && typeof m.locationId === 'string' && typeof m.expiresAt === 'string') {
      return m as TabletSessionMarker;
    }
  } catch {}
  return null;
}

export function isTabletSessionExpired(m: TabletSessionMarker, now = Date.now()): boolean {
  const t = Date.parse(m.expiresAt);
  return !Number.isFinite(t) || t <= now;
}

export function isTabletSessionActive(now = Date.now()): boolean {
  const m = getTabletSession();
  return !!m && !isTabletSessionExpired(m, now);
}

function writeMarker(m: TabletSessionMarker) {
  try { localStorage.setItem(TABLET_SESSION_KEY, JSON.stringify(m)); } catch {}
}

export function clearTabletSessionMarker() {
  try { localStorage.removeItem(TABLET_SESSION_KEY); } catch {}
}

let starting = false;
/** True while Open app is installing the employee session (the shell must not treat it as stale). */
export function isTabletSessionStarting(): boolean {
  return starting;
}

// ------------------------------------------------------------------ storage cleanup

/** Keys that belong to the TABLET, never the employee. Never removed on logout. */
const PROTECTED_PREFIXES = ['croohq_punch_device', 'croohq_kiosk', 'punch-clock-day-mode'];

const isProtectedKey = (k: string) => PROTECTED_PREFIXES.some((p) => k.startsWith(p));

/**
 * localStorage keys to remove when an employee tablet session ends: anything carrying the employee's
 * id, the signed-in auth token, the cached current store, and the marker. Pairing / kiosk keys stay.
 */
export function employeeStorageKeysToClear(keys: string[], userId: string | null): string[] {
  return keys.filter((k) => {
    if (isProtectedKey(k)) return false;
    if (k === TABLET_SESSION_KEY) return true;
    if (k === 'currentLocationId' || k === 'currentLocationCache') return true;
    if (k.startsWith('sb-') && k.endsWith('-auth-token')) return true;
    if (userId && k.includes(userId)) return true;
    return false;
  });
}

/** sessionStorage keys to remove: everything except the tablet's own kiosk keys. */
export function sessionKeysToClear(keys: string[]): string[] {
  return keys.filter((k) => !isProtectedKey(k));
}

function listKeys(store: Storage): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k) out.push(k);
    }
  } catch {}
  return out;
}

export function clearEmployeeStorage(userId: string | null) {
  for (const k of employeeStorageKeysToClear(listKeys(localStorage), userId)) {
    try { localStorage.removeItem(k); } catch {}
  }
  for (const k of sessionKeysToClear(listKeys(sessionStorage))) {
    try { sessionStorage.removeItem(k); } catch {}
  }
}

// ------------------------------------------------------------------ edge calls

async function invokeService(body: Record<string, unknown>, timeoutMs: number, accessToken?: string) {
  try {
    const { data, error } = await withTimeout(
      supabase.functions.invoke('tablet-session-service', {
        body,
        ...(accessToken ? { headers: { Authorization: 'Bearer ' + accessToken } } : {}),
      }) as Promise<any>,
      timeoutMs,
      'tablet-session-service timeout',
    );
    if (!error) return { data, status: 200 };
    let parsed: any = null;
    let status: number | null = null;
    const ctx: any = (error as any)?.context;
    if (ctx && typeof ctx === 'object' && typeof ctx.status === 'number') {
      status = ctx.status;
      try { parsed = await (typeof ctx.clone === 'function' ? ctx.clone() : ctx).json(); } catch {}
    }
    return { data: parsed, status };
  } catch {
    return { data: null, status: null };
  }
}

// ------------------------------------------------------------------ start

export type StartResult =
  | { status: 'ok'; userId: string }
  | { status: 'locked'; retryAfterSeconds: number; message: string }
  | { status: 'refused'; reason: string; message: string };

const DEFAULT_ERROR = "Couldn't open the app. Try again.";

export async function startTabletSession(code: string): Promise<StartResult> {
  const pairing = getPairing();
  if (!pairing?.deviceId || !pairing.deviceSecret) {
    return { status: 'refused', reason: 'not_paired', message: 'This punch clock needs re-pairing. Ask a manager.' };
  }
  const { data: cur } = await supabase.auth.getSession().catch(() => ({ data: { session: null } } as any));
  const deviceSession = cur?.session;
  if (!deviceSession || !isPunchDeviceUser(deviceSession.user)) {
    return { status: 'refused', reason: 'not_paired', message: 'This punch clock needs re-pairing. Ask a manager.' };
  }
  // Keep the tablet's own session safe before anything is swapped in.
  updateStoredSession({
    access_token: deviceSession.access_token,
    refresh_token: deviceSession.refresh_token,
    expires_at: deviceSession.expires_at,
  });

  const { data } = await invokeService({ action: 'begin', deviceId: pairing.deviceId, deviceSecret: pairing.deviceSecret, code }, 15000);
  const status = typeof data?.status === 'string' ? data.status : 'error';
  const message = typeof data?.message === 'string' ? data.message : DEFAULT_ERROR;
  if (status === 'locked') {
    const n = Number(data?.retry_after_seconds);
    return { status: 'locked', retryAfterSeconds: Number.isFinite(n) && n > 0 ? Math.ceil(n) : 60, message };
  }
  if (status !== 'ok' || !data?.session?.access_token || !data?.session?.refresh_token || !data?.tabletSession?.id) {
    return { status: 'refused', reason: status, message };
  }

  starting = true;
  try {
    writeMarker({
      id: data.tabletSession.id,
      userId: data.userId,
      locationId: data.tabletSession.locationId,
      deviceId: pairing.deviceId,
      startedAt: Date.now(),
      expiresAt: data.tabletSession.expiresAt,
    });
    const set = await withTimeout(
      supabase.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }) as Promise<any>,
      8000,
      'setSession timeout',
    ).catch(() => ({ data: { session: null }, error: { message: 'timeout' } }));
    if (set?.error || !set?.data?.session) {
      // Could not install it: end it on the server with its own token, put the tablet back.
      await invokeService({ action: 'end', tabletSessionId: data.tabletSession.id, reason: 'signed_out' }, 6000, data.session.access_token);
      clearTabletSessionMarker();
      await enterKioskMode('boot-restore').catch(() => false);
      return { status: 'refused', reason: 'error', message: DEFAULT_ERROR };
    }
    return { status: 'ok', userId: data.userId };
  } finally {
    starting = false;
  }
}

// ------------------------------------------------------------------ end

let ending: Promise<void> | null = null;

export type EndOptions = {
  clearQueryCache?: () => void;
  /** Where to land afterwards. Default: hard reload to /punch-clock (nothing kept in memory). */
  goToPunchClock?: () => void;
};

export function endTabletSession(reason: EndReason, opts: EndOptions = {}): Promise<void> {
  if (ending) return ending;
  ending = (async () => {
    const marker = getTabletSession();
    const { data: cur } = await supabase.auth.getSession().catch(() => ({ data: { session: null } } as any));
    const session = cur?.session ?? null;
    const employeeSession = session && !isPunchDeviceUser(session.user) ? session : null;
    const userId = marker?.userId ?? employeeSession?.user?.id ?? null;

    // 0. Visual only: start fading to black alongside the end steps (does not delay them).
    const faded = fadeOutToBlack().catch(() => {});

    // 1. Server: end + revoke this tablet session (and sign that one session out).
    if (marker && employeeSession) {
      await invokeService({ action: 'end', tabletSessionId: marker.id, reason }, 6000, employeeSession.access_token);
    }
    // 2. Client sign-out, scope local = only this session (never the employee's phone).
    if (employeeSession) {
      await withTimeout(supabase.auth.signOut({ scope: 'local' }) as Promise<any>, 6000, 'signOut timeout').catch(() => {});
    }
    // 3. Wipe what the employee left behind. Pairing keys are protected.
    try { opts.clearQueryCache?.(); } catch {}
    try { clearPersisted(); } catch {}
    clearEmployeeStorage(userId);
    clearTabletSessionMarker();

    // 4. Put the tablet's own device session back (durable device secret), then the PIN pad.
    await enterKioskMode('boot-restore').catch(() => false);
    if (opts.goToPunchClock) opts.goToPunchClock();
    else {
      await faded;
      markPunchExitFade();
      try { window.location.replace('/punch-clock'); } catch {}
    }
  })().finally(() => {
    ending = null;
  });
  return ending;
}
