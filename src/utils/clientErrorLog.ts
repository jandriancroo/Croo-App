/**
 * Tiny freeze / error log into the existing client_debug_logs table (insert = signed-in users,
 * read = super admins only). No migration.
 *
 * Andy piggyback (security): every event is scrubbed before it leaves the device —
 *   - access_token / refresh_token / apikey values, "Bearer ..." headers and JWT-shaped strings removed
 *   - query strings and #fragments stripped from every URL (route, source, stack frames)
 *   - no form values, PINs or punch codes are ever collected (we only log error text, route, build)
 *   - message and stack capped at ~2 KB each
 *   - at most 20 rows per session, and the same message at most once a minute
 */
import { serverDebugLog } from './serverDebugLog';
import { LOADED_VERSION } from './buildVersion';
import { isNativeShell } from './nativeShell';

export const MAX_ROWS_PER_SESSION = 20;
export const MAX_FIELD_CHARS = 2000;
const COUNT_KEY = 'croohq_client_error_log_count_v1';
const DEDUPE_MS = 60_000;

let userId: string | null = null;
let memCount = 0;
const lastSeen = new Map<string, number>();

export function setClientErrorLogUser(id: string | null | undefined) {
  userId = id ?? null;
}

/** Remove secrets and URL query/fragments from any text. */
export function scrubText(input: unknown, max = MAX_FIELD_CHARS): string {
  let s = typeof input === 'string' ? input : input == null ? '' : String(input);
  // URLs (absolute or relative): drop ?query and #fragment, keep path and any :line:col.
  s = s.replace(/((?:[a-z][a-z0-9+.-]*:\/\/[^\s?#'"()<>]*)|(?:\/[^\s?#'"()<>]*))[?#][^\s'"()<>]*/gi, '$1');
  // Bearer tokens.
  s = s.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [redacted]');
  // JWT-shaped strings.
  s = s.replace(/eyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*){0,2}/g, '[jwt]');
  // key=value / "key": "value" for token-ish keys, PINs and punch codes.
  s = s.replace(
    /(access_token|refresh_token|id_token|provider_token|apikey|api_key|x-api-key|token|password|passcode|pin|punch_?code)(["']?\s*[:=]\s*["']?)[^\s&"',;}]+/gi,
    '$1$2[redacted]',
  );
  if (s.length > max) s = s.slice(0, max) + '…';
  return s;
}

function shellKind(): 'native' | 'pwa' | 'web' {
  if (isNativeShell()) return 'native';
  try {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches || (navigator as any).standalone === true;
    return standalone ? 'pwa' : 'web';
  } catch {
    return 'web';
  }
}

function readCount(): number {
  try { return Math.max(memCount, parseInt(sessionStorage.getItem(COUNT_KEY) || '0', 10) || 0); } catch { return memCount; }
}
function bumpCount(n: number) {
  memCount = n;
  try { sessionStorage.setItem(COUNT_KEY, String(n)); } catch { /* ignore */ }
}

/** Log one event. Cheap, fire-and-forget, never throws. Returns true when a row was sent. */
export function logClientEvent(
  tag: 'js_error' | 'promise_rejection' | 'stuck_pointer_cleared',
  fields: { message?: unknown; stack?: unknown; source?: unknown; trigger?: string } = {},
): boolean {
  try {
    if (!userId) return false; // insert policy needs a signed-in user
    const count = readCount();
    if (count >= MAX_ROWS_PER_SESSION) return false;
    const message = scrubText(fields.message);
    const key = tag + '|' + message.slice(0, 200);
    const now = Date.now();
    const prev = lastSeen.get(key);
    if (prev && now - prev < DEDUPE_MS) return false;
    lastSeen.set(key, now);
    bumpCount(count + 1);
    const route = typeof window !== 'undefined' ? scrubText(window.location.pathname, 300) : '';
    const payload: Record<string, unknown> = {
      route,
      build: LOADED_VERSION,
      shell: shellKind(),
    };
    if (message) payload.message = message;
    if (fields.stack) payload.stack = scrubText(fields.stack);
    if (fields.source) payload.source = scrubText(fields.source, 300);
    if (fields.trigger) payload.trigger = String(fields.trigger).slice(0, 40);
    serverDebugLog('client_' + tag, { userId, payload });
    return true;
  } catch {
    return false;
  }
}

/** Global listeners (installed once from App). Returns an uninstall function. */
export function installClientErrorLog(): () => void {
  if (typeof window === 'undefined') return () => {};
  const onError = (e: ErrorEvent) => {
    logClientEvent('js_error', { message: e.message, stack: (e.error as Error | undefined)?.stack, source: e.filename });
  };
  const onRejection = (e: PromiseRejectionEvent) => {
    const r: any = e.reason;
    logClientEvent('promise_rejection', { message: r?.message ?? String(r), stack: r?.stack });
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

/** Test-only reset. */
export function __resetClientErrorLog() {
  userId = null;
  memCount = 0;
  lastSeen.clear();
  try { sessionStorage.removeItem(COUNT_KEY); } catch { /* ignore */ }
}
