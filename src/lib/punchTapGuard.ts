/**
 * Tablet punch clock tap guard (Part 3). Pure helpers, no React, no network.
 *
 * Jordan's final call (2026-12-10 5:08 PM PT): every tap that reaches the server is saved as
 * tapped, so there is NO "same button within 3 seconds" drop. Instead:
 *   1. a lock: from the moment a punch starts saving until the screen goes back to the PIN pad
 *      (15 s safety release), the buttons are disabled and further taps do nothing;
 *   2. a state check on Start Break / End Break / Clock Out (Clock In keeps its existing checks);
 *   3. one punch id per tap, reused on the automatic retry, so a retried request cannot add a
 *      second row (the second insert hits the primary key and is treated as "already saved").
 */

export type PunchAction = 'clock_in' | 'clock_out' | 'break_start' | 'break_end';

export const PUNCH_STATE_MESSAGES = {
  alreadyOnBreak: "You're already on break.",
  notOnBreak: "You're not on break.",
  endBreakFirst: 'End your break first.',
  notClockedIn: "You're not clocked in.",
} as const;

/**
 * Is this tap allowed given the person's latest punch? Returns null when allowed, otherwise the
 * message to show (nothing is saved). Clock In always returns null: its existing checks in
 * PunchClock.handleClockIn stay exactly as they are.
 */
export function checkPunchState(action: PunchAction, lastPunchType: string | null | undefined): string | null {
  const last = lastPunchType ?? null;
  const off = last === null || last === 'clock_out';
  switch (action) {
    case 'clock_in':
      return null;
    case 'break_start':
      if (off) return PUNCH_STATE_MESSAGES.notClockedIn;
      if (last === 'break_start') return PUNCH_STATE_MESSAGES.alreadyOnBreak;
      return null;
    case 'break_end':
      if (off) return PUNCH_STATE_MESSAGES.notClockedIn;
      if (last !== 'break_start') return PUNCH_STATE_MESSAGES.notOnBreak;
      return null;
    case 'clock_out':
      if (off) return PUNCH_STATE_MESSAGES.notClockedIn;
      if (last === 'break_start') return PUNCH_STATE_MESSAGES.endBreakFirst;
      return null;
  }
}

export const PUNCH_LOCK_SAFETY_MS = 15000;

export interface PunchLock {
  /** Take the lock. False when it is already held (the tap is ignored). */
  acquire(): boolean;
  /** After a successful save: keep the lock held until release(), or the safety timer. */
  holdAfterSuccess(ms?: number): void;
  /** Unlock and clear the safety timer. Safe to call any number of times. */
  release(): void;
  isHeld(): boolean;
}

export function createPunchLock(onChange?: (held: boolean) => void): PunchLock {
  let held = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
  };
  const set = (v: boolean) => {
    if (held === v) return;
    held = v;
    onChange?.(v);
  };
  return {
    acquire() {
      if (held) return false;
      set(true);
      return true;
    },
    holdAfterSuccess(ms = PUNCH_LOCK_SAFETY_MS) {
      clear();
      set(true);
      timer = setTimeout(() => { timer = null; set(false); }, ms);
    },
    release() {
      clear();
      set(false);
    },
    isHeld: () => held,
  };
}

/** One id per tap. crypto.randomUUID where available (iPad Safari 15.4+), else getRandomValues. */
export function newPunchId(): string {
  const c = (globalThis as { crypto?: Partial<Crypto> }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID.call(c);
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues.call(c, b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * The retry sent the same punch id and the server said "that id already exists": the first
 * request DID save. Only a unique violation on the primary key counts; anything else is a real error.
 */
export function isAlreadySavedError(err: { code?: string | null; message?: string | null; details?: string | null } | null | undefined): boolean {
  if (!err || err.code !== '23505') return false;
  const text = `${err.message ?? ''} ${err.details ?? ''}`;
  return text.includes('time_punches_pkey');
}

export type InsertResult = { error: { message: string; code?: string | null; details?: string | null } | null };

/**
 * The tablet's write-with-one-repair-and-retry, with a per-tap id. `send` performs one insert;
 * `repair` renews the device session (returns false when it can't). The same row (same id) is
 * sent on both attempts, so a first request that actually landed can never become two rows.
 * Messages are the ones PunchClock already showed.
 */
export async function insertPunchOnce(
  row: Record<string, unknown>,
  deps: {
    send: (row: Record<string, unknown>) => Promise<InsertResult>;
    isPaired: () => boolean;
    repair: () => Promise<boolean>;
    isPairingDead: () => boolean;
  },
): Promise<{ error: { message: string } | null }> {
  const withId = row.id ? row : { ...row, id: newPunchId() };

  let needsRepair = false;
  try {
    const first = await deps.send(withId);
    if (!first?.error) return { error: null };
    const msg = String(first.error?.message || '');
    needsRepair = /jwt|token|expired|unauthor|not authenticated|permission|row-level/i.test(msg);
    if (!needsRepair) return { error: first.error };
  } catch {
    needsRepair = true; // hung request — treat as a dead session
  }

  if (!needsRepair || !deps.isPaired()) {
    return { error: { message: 'Could not reach the punch clock. Check the tablet’s internet and try again.' } };
  }

  const repaired = await deps.repair();
  if (!repaired) {
    if (deps.isPairingDead()) {
      return { error: { message: 'This tablet was removed from CrooHQ. Tell a manager — your time will be added manually.' } };
    }
    return { error: { message: 'This tablet lost its connection to CrooHQ. Tell a manager — your time will be added manually.' } };
  }

  try {
    const second = await deps.send(withId);
    if (second?.error) {
      if (isAlreadySavedError(second.error)) return { error: null }; // first attempt landed
      return { error: second.error };
    }
    return { error: null };
  } catch {
    return { error: { message: 'Punch timed out. Check the tablet’s internet and try again.' } };
  }
}
