import { supabase } from '@/integrations/supabase/client';

/**
 * Short-term log of failed checklist photo uploads (master list section 6 #1).
 * Writes to the existing public.client_debug_logs table for every user, and
 * stops by itself after LOG_UNTIL. Small entries that cannot be sent (offline,
 * signed out) wait in localStorage and are sent later.
 * Never throws: logging must never break the upload flow.
 * Never records image contents, PINs or secrets.
 */
export const CHECKLIST_PHOTO_LOG_TAG = 'checklist_photo_upload_failure';
/** Logging stops at the start of Jan 10, 2027 Pacific time (about two weeks after Dec 26, 2026). */
export const CHECKLIST_PHOTO_LOG_UNTIL = '2027-01-10T08:00:00.000Z';
const QUEUE_KEY = 'croo_checklist_photo_log_queue_v1';
const MAX_QUEUE = 50;
const MAX_ERROR_LEN = 300;

export type ChecklistPhotoLogOutcome = 'attempt_failed' | 'final_failure' | 'recovered_retry';

export interface ChecklistPhotoLogEntry {
  userId: string | null;
  locationId: string | null;
  submissionId: string | null;
  itemId: string | null;
  stage: 'compress' | 'upload' | 'duplicate_check' | 'save';
  attempt: number;
  manualRetry: boolean;
  outcome: ChecklistPhotoLogOutcome;
  error: string;
  online: boolean | null;
  at: string;
}

interface QueuedRow {
  tag: string;
  user_id: string | null;
  location_id: string | null;
  submission_id: string | null;
  item_id: string | null;
  payload: Record<string, unknown>;
  user_agent: string | null;
}

export function checklistPhotoLoggingActive(now: number = Date.now()): boolean {
  return now < Date.parse(CHECKLIST_PHOTO_LOG_UNTIL);
}

/** Keep only a short error message; drop URLs and anything that looks like a token. */
export function safeErrorText(error: unknown): string {
  try {
    const e = error as { message?: unknown; error?: unknown; statusCode?: unknown; status?: unknown } | null;
    let msg = typeof error === 'string' ? error : String(e?.message ?? e?.error ?? error ?? 'unknown');
    const status = e?.statusCode ?? e?.status;
    if (status != null && !msg.includes(String(status))) msg = `${status} ${msg}`;
    msg = msg.replace(/https?:\/\/\S+/gi, '[url]').replace(/(bearer\s+)\S+/gi, '$1[redacted]').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]');
    return msg.slice(0, MAX_ERROR_LEN);
  } catch {
    return 'unknown';
  }
}

function readQueue(): QueuedRow[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(rows: QueuedRow[]): void {
  try {
    if (rows.length === 0) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(rows.slice(-MAX_QUEUE)));
  } catch {
    /* storage full or blocked: drop quietly */
  }
}

function enqueue(row: QueuedRow): void {
  writeQueue([...readQueue(), row]);
}

async function insertRow(row: QueuedRow): Promise<boolean> {
  try {
    const { error } = await supabase.from('client_debug_logs').insert(row as never);
    return !error;
  } catch {
    return false;
  }
}

let flushing = false;
/** Send queued entries, oldest first. Stops at the first failure and keeps the rest. */
export async function flushChecklistPhotoLogs(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    if (!checklistPhotoLoggingActive()) {
      writeQueue([]);
      return;
    }
    let queue = readQueue();
    while (queue.length > 0) {
      const ok = await insertRow(queue[0]);
      if (!ok) break;
      queue = readQueue().slice(1);
      writeQueue(queue);
    }
  } catch {
    /* never break the app */
  } finally {
    flushing = false;
  }
}

export function logChecklistPhotoUpload(
  entry: Omit<ChecklistPhotoLogEntry, 'at' | 'online' | 'error'> & { error: unknown },
): void {
  try {
    if (!checklistPhotoLoggingActive()) return;
    const online = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : null;
    const row: QueuedRow = {
      tag: CHECKLIST_PHOTO_LOG_TAG,
      user_id: entry.userId ?? null,
      location_id: entry.locationId ?? null,
      submission_id: entry.submissionId ?? null,
      item_id: entry.itemId ?? null,
      payload: {
        stage: entry.stage,
        attempt: entry.attempt,
        manualRetry: entry.manualRetry,
        outcome: entry.outcome,
        final: entry.outcome === 'final_failure',
        error: safeErrorText(entry.error),
        online,
        at: new Date().toISOString(),
      },
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
    };
    if (online === false) {
      enqueue(row);
      return;
    }
    void insertRow(row).then((ok) => {
      if (!ok) enqueue(row);
      else void flushChecklistPhotoLogs();
    });
  } catch {
    /* never break the upload flow */
  }
}

let listening = false;
/** Send queued entries when the phone comes back online or the checklist opens. */
export function startChecklistPhotoLogFlush(): () => void {
  try {
    void flushChecklistPhotoLogs();
    if (typeof window === 'undefined' || listening) return () => {};
    listening = true;
    const onOnline = () => { void flushChecklistPhotoLogs(); };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      listening = false;
    };
  } catch {
    return () => {};
  }
}
