/**
 * Offline punch queue for the tablet punch clock (Part 3b).
 *
 * When a paired punch clock tablet loses internet (or a punch request fails with a transient
 * network/timeout error), the punch is persisted in localStorage with its original punch_time
 * and its per-tap UUID (same id used for the initial attempt). When internet returns, queued
 * punches replay strictly in FIFO order via insertPunchOnce. Because each punch keeps its UUID,
 * a punch that actually landed before a dropped reply hits time_punches_pkey (23505) on replay
 * and is treated as already saved — zero duplicates, zero schema changes.
 *
 * Security: NEVER store PINs, tokens, or auth credentials here. Only the time_punches insert row
 * (UUIDs, punch_type, punch_time, notes) is stored.
 *
 * Fast disable / undo:
 *   - Per-tablet (instant, no deploy): localStorage.setItem('croo_offline_punch_queue_disabled', 'true')
 *   - Fleet-wide (1-line code revert): flip OFFLINE_PUNCH_QUEUE_DEFAULT_ENABLED to false
 */

import {
  insertPunchOnce,
  isAlreadySavedError,
  newPunchId,
  type InsertResult,
  type PunchAction,
} from './punchTapGuard';

/** Fleet-wide kill switch. Flip to false and republish to disable offline queuing everywhere. */
export const OFFLINE_PUNCH_QUEUE_DEFAULT_ENABLED = true;

export const OFFLINE_PUNCH_QUEUE_STORAGE_KEY = 'croo_offline_punch_queue_v1';
export const OFFLINE_PUNCH_FAILED_STORAGE_KEY = 'croo_offline_punch_failed_v1';
export const OFFLINE_PUNCH_DISABLE_KEY = 'croo_offline_punch_queue_disabled';
export const OFFLINE_PUNCH_QUEUE_EVENT = 'croohq:offline-punch-queue-changed';

export const MAX_OFFLINE_QUEUE_ITEMS = 500;
export const MAX_FAILED_QUEUE_ITEMS = 50;

export interface OfflinePunchRow {
  id: string;
  user_id: string;
  shift_id: string | null;
  punch_type: PunchAction;
  punch_time: string;
  location_id: string;
  created_by: string;
  notes?: string;
}

export interface QueuedPunch {
  id: string;
  row: OfflinePunchRow;
  queuedAt: string;
  attempts: number;
  lastError?: string | null;
}

export interface FailedQueuedPunch extends QueuedPunch {
  failedAt: string;
  failureReason: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function notifyQueueChanged(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(OFFLINE_PUNCH_QUEUE_EVENT));
    }
  } catch {
    // Non-browser or restricted environment; ignore.
  }
}

/**
 * True when the offline punch queue is enabled.
 * Fast per-tablet undo: localStorage.setItem('croo_offline_punch_queue_disabled', 'true').
 */
export function isOfflinePunchQueueEnabled(storage: StorageLike | null = defaultStorage()): boolean {
  if (!OFFLINE_PUNCH_QUEUE_DEFAULT_ENABLED) return false;
  if (!storage) return true;
  try {
    return storage.getItem(OFFLINE_PUNCH_DISABLE_KEY) !== 'true';
  } catch {
    return true;
  }
}

/** Toggle the per-tablet kill switch in localStorage. */
export function setOfflinePunchQueueDisabled(
  disabled: boolean,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    if (disabled) storage.setItem(OFFLINE_PUNCH_DISABLE_KEY, 'true');
    else storage.removeItem(OFFLINE_PUNCH_DISABLE_KEY);
    notifyQueueChanged();
  } catch {
    // Ignore storage errors.
  }
}

function isValidQueuedPunch(x: unknown): x is QueuedPunch {
  if (!x || typeof x !== 'object') return false;
  const q = x as Record<string, unknown>;
  if (typeof q.id !== 'string' || !q.id) return false;
  const r = q.row as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object') return false;
  return (
    typeof r.id === 'string' &&
    typeof r.user_id === 'string' &&
    typeof r.punch_type === 'string' &&
    typeof r.punch_time === 'string' &&
    typeof r.location_id === 'string'
  );
}

/** Read queued punches in FIFO order. Corrupted storage returns [] instead of throwing. */
export function readOfflinePunchQueue(storage: StorageLike | null = defaultStorage()): QueuedPunch[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_PUNCH_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidQueuedPunch);
  } catch {
    return [];
  }
}

function writeOfflinePunchQueue(items: QueuedPunch[], storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    if (items.length === 0) {
      storage.removeItem(OFFLINE_PUNCH_QUEUE_STORAGE_KEY);
    } else {
      storage.setItem(OFFLINE_PUNCH_QUEUE_STORAGE_KEY, JSON.stringify(items.slice(-MAX_OFFLINE_QUEUE_ITEMS)));
    }
    notifyQueueChanged();
    return true;
  } catch {
    return false;
  }
}

export function getOfflinePunchCount(storage: StorageLike | null = defaultStorage()): number {
  return readOfflinePunchQueue(storage).length;
}

export function readFailedOfflinePunches(storage: StorageLike | null = defaultStorage()): FailedQueuedPunch[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_PUNCH_FAILED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function recordFailedOfflinePunch(
  item: QueuedPunch,
  reason: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const existing = readFailedOfflinePunches(storage).filter((f) => f.id !== item.id);
    const next: FailedQueuedPunch = {
      ...item,
      failedAt: new Date().toISOString(),
      failureReason: reason,
    };
    storage.setItem(
      OFFLINE_PUNCH_FAILED_STORAGE_KEY,
      JSON.stringify([...existing, next].slice(-MAX_FAILED_QUEUE_ITEMS)),
    );
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Strip any unexpected fields so only the clean time_punches row (never a PIN or token) is stored.
 */
export function sanitizeOfflinePunchRow(row: Record<string, unknown>): OfflinePunchRow {
  const id = typeof row.id === 'string' && row.id ? row.id : newPunchId();
  const clean: OfflinePunchRow = {
    id,
    user_id: String(row.user_id),
    shift_id: typeof row.shift_id === 'string' && row.shift_id ? row.shift_id : null,
    punch_type: row.punch_type as PunchAction,
    punch_time: String(row.punch_time),
    location_id: String(row.location_id),
    created_by: String(row.created_by ?? row.user_id),
  };
  if (typeof row.notes === 'string' && row.notes.length > 0) {
    clean.notes = row.notes;
  }
  return clean;
}

/**
 * True when an insert failure is transient (offline, network drop, timeout, gateway 5xx) and
 * safe to queue/retry later. False for permanent DB constraint/validation/permission rejections.
 */
export function isQueueablePunchError(
  err: { message?: string | null; code?: string | null; details?: string | null; status?: number | null } | null | undefined,
  opts?: { isOnline?: boolean; isPairingDead?: boolean },
): boolean {
  if (opts?.isPairingDead) return false;
  if (opts?.isOnline === false) return true;
  if (!err) return false;
  if (isAlreadySavedError(err)) return false;

  const code = String(err.code ?? '').trim();
  // Permanent PostgreSQL / PostgREST data, constraint, or privilege errors should not retry forever.
  // (22xxx = data exception, 23xxx = integrity constraint, 42xxx = syntax/access rule)
  if (/^(22|23|42)[0-9A-Z]{3}$/i.test(code)) return false;

  if (typeof err.status === 'number' && err.status >= 500 && err.status < 600) return true;

  const msg = String(err.message ?? '').toLowerCase();
  if (
    msg.includes('removed from croohq') ||
    msg.includes('row-level security') ||
    msg.includes('violates foreign key') ||
    msg.includes('violates check constraint') ||
    msg.includes('invalid input syntax')
  ) {
    return false;
  }

  return (
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('internet') ||
    msg.includes('lost its connection') ||
    msg.includes('could not reach the punch clock') ||
    msg.includes('aborterror') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('gateway timeout')
  );
}

/**
 * Append a punch to the persistent offline queue in FIFO order, deduplicating by punch id.
 * Preserves the exact original punch_time captured at tap time.
 */
export function enqueueOfflinePunch(
  row: Record<string, unknown>,
  storage: StorageLike | null = defaultStorage(),
  nowIso: string = new Date().toISOString(),
): { queued: boolean; item: QueuedPunch; count: number } {
  const cleanRow = sanitizeOfflinePunchRow(row);
  const existing = readOfflinePunchQueue(storage);
  const already = existing.find((q) => q.id === cleanRow.id);
  if (already) {
    return { queued: true, item: already, count: existing.length };
  }
  const item: QueuedPunch = {
    id: cleanRow.id,
    row: cleanRow,
    queuedAt: nowIso,
    attempts: 0,
    lastError: null,
  };
  const next = [...existing, item];
  const saved = writeOfflinePunchQueue(next, storage);
  return { queued: saved, item, count: saved ? next.length : existing.length };
}

/** Remove one punch by id from the queue (re-reads storage first so concurrent enqueues survive). */
export function removeOfflinePunch(id: string, storage: StorageLike | null = defaultStorage()): number {
  const existing = readOfflinePunchQueue(storage);
  const next = existing.filter((q) => q.id !== id);
  if (next.length !== existing.length) {
    writeOfflinePunchQueue(next, storage);
  }
  return next.length;
}

/**
 * Merge a user's server-side lastPunch with any unsynced local queued punches for the same store,
 * returning whichever has the latest punch_time (applying the same 16h lookback and 8h clock_out
 * expiry as PunchClock.checkLastPunch).
 */
export function mergeLastPunchWithQueue<T extends { id: string; punch_type: string; punch_time: string; shift_id?: string | null; notes?: string | null }>(
  serverLastPunch: T | null,
  userId: string,
  locationId: string | null | undefined,
  options?: {
    queue?: QueuedPunch[];
    storage?: StorageLike | null;
    now?: Date;
  },
): T | OfflinePunchRow | null {
  const now = options?.now ?? new Date();
  const lookbackMs = now.getTime() - 16 * 60 * 60 * 1000;
  const queue = options?.queue ?? readOfflinePunchQueue(options?.storage ?? defaultStorage());

  let latestQueued: OfflinePunchRow | null = null;
  let latestQueuedMs = -Infinity;

  for (const item of queue) {
    if (item.row.user_id !== userId) continue;
    if (locationId && item.row.location_id !== locationId) continue;
    const t = new Date(item.row.punch_time).getTime();
    if (!Number.isFinite(t) || t < lookbackMs) continue;
    if (t >= latestQueuedMs) {
      latestQueuedMs = t;
      latestQueued = item.row;
    }
  }

  let candidate: T | OfflinePunchRow | null = serverLastPunch;
  if (latestQueued) {
    const serverMs = serverLastPunch ? new Date(serverLastPunch.punch_time).getTime() : -Infinity;
    if (!serverLastPunch || !Number.isFinite(serverMs) || latestQueuedMs >= serverMs) {
      candidate = latestQueued;
    }
  }

  if (candidate && candidate.punch_type === 'clock_out') {
    const hoursSince = (now.getTime() - new Date(candidate.punch_time).getTime()) / (1000 * 60 * 60);
    if (hoursSince > 8) return null;
  }

  return candidate;
}

export interface FlushOfflineQueueDeps {
  send: (row: Record<string, unknown>) => Promise<InsertResult>;
  isPaired: () => boolean;
  repair: () => Promise<boolean>;
  isPairingDead: () => boolean;
  isOnline?: () => boolean;
  storage?: StorageLike | null;
  onItemSent?: (item: QueuedPunch) => void;
}

export interface FlushOfflineQueueResult {
  sent: number;
  remaining: number;
  permanentlyFailed: number;
  stoppedOnError: string | null;
}

let inFlightFlush: Promise<FlushOfflineQueueResult> | null = null;

/** True while a FIFO flush is currently running. */
export function isOfflinePunchQueueFlushing(): boolean {
  return inFlightFlush !== null;
}

/**
 * Flush queued punches in strict FIFO order. Single-flight: concurrent callers share the active
 * flush promise so two replays can never race on the same head item.
 */
export function flushOfflinePunchQueue(deps: FlushOfflineQueueDeps): Promise<FlushOfflineQueueResult> {
  if (inFlightFlush) return inFlightFlush;
  inFlightFlush = runFlush(deps).finally(() => {
    inFlightFlush = null;
  });
  return inFlightFlush;
}

async function runFlush(deps: FlushOfflineQueueDeps): Promise<FlushOfflineQueueResult> {
  const storage = deps.storage !== undefined ? deps.storage : defaultStorage();
  const checkOnline = deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  if (!isOfflinePunchQueueEnabled(storage)) {
    return {
      sent: 0,
      remaining: readOfflinePunchQueue(storage).length,
      permanentlyFailed: 0,
      stoppedOnError: null,
    };
  }

  if (!checkOnline() || deps.isPairingDead()) {
    return {
      sent: 0,
      remaining: readOfflinePunchQueue(storage).length,
      permanentlyFailed: 0,
      stoppedOnError: deps.isPairingDead() ? 'Tablet pairing revoked' : 'Offline',
    };
  }

  let sent = 0;
  let permanentlyFailed = 0;
  let stoppedOnError: string | null = null;

  // Always read the head fresh from storage so punches enqueued mid-flush are preserved and picked up.
  while (true) {
    if (!checkOnline() || deps.isPairingDead()) {
      stoppedOnError = deps.isPairingDead() ? 'Tablet pairing revoked' : 'Offline';
      break;
    }

    const current = readOfflinePunchQueue(storage);
    if (current.length === 0) break;

    const head = current[0];
    const result = await insertPunchOnce(head.row as unknown as Record<string, unknown>, {
      send: deps.send,
      isPaired: deps.isPaired,
      repair: deps.repair,
      isPairingDead: deps.isPairingDead,
    });

    if (!result.error || isAlreadySavedError(result.error as { code?: string | null; message?: string | null; details?: string | null })) {
      removeOfflinePunch(head.id, storage);
      sent += 1;
      deps.onItemSent?.(head);
      continue;
    }

    const errObj = result.error as { message?: string; code?: string | null; details?: string | null; status?: number | null };
    const transient = isQueueablePunchError(errObj, {
      isOnline: checkOnline(),
      isPairingDead: deps.isPairingDead(),
    });

    if (transient || deps.isPairingDead()) {
      // Preserve strict FIFO order: update attempt count on head and stop flushing until next trigger.
      const fresh = readOfflinePunchQueue(storage).map((q) =>
        q.id === head.id
          ? { ...q, attempts: q.attempts + 1, lastError: errObj.message ?? 'Sync failed' }
          : q,
      );
      writeOfflinePunchQueue(fresh, storage);
      stoppedOnError = errObj.message ?? 'Sync failed';
      break;
    }

    // Permanent DB/validation error: move head to dead-letter list so other employees aren't blocked.
    recordFailedOfflinePunch(head, errObj.message ?? 'Permanent error', storage);
    removeOfflinePunch(head.id, storage);
    permanentlyFailed += 1;
  }

  return {
    sent,
    remaining: readOfflinePunchQueue(storage).length,
    permanentlyFailed,
    stoppedOnError,
  };
}
