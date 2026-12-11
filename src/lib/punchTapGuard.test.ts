import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PUNCH_STATE_MESSAGES as M, checkPunchState, createPunchLock, insertPunchOnce, isAlreadySavedError, newPunchId,
} from './punchTapGuard';

describe('checkPunchState', () => {
  it('Clock In is always left to the existing checks', () => {
    for (const last of [null, undefined, 'clock_in', 'break_start', 'break_end', 'clock_out']) {
      expect(checkPunchState('clock_in', last)).toBeNull();
    }
  });
  it('Start Break', () => {
    expect(checkPunchState('break_start', 'clock_in')).toBeNull();
    expect(checkPunchState('break_start', 'break_end')).toBeNull();
    expect(checkPunchState('break_start', 'break_start')).toBe(M.alreadyOnBreak);
    expect(checkPunchState('break_start', null)).toBe(M.notClockedIn);
    expect(checkPunchState('break_start', 'clock_out')).toBe(M.notClockedIn);
  });
  it('End Break', () => {
    expect(checkPunchState('break_end', 'break_start')).toBeNull();
    expect(checkPunchState('break_end', 'clock_in')).toBe(M.notOnBreak);
    expect(checkPunchState('break_end', 'break_end')).toBe(M.notOnBreak);
    expect(checkPunchState('break_end', undefined)).toBe(M.notClockedIn);
    expect(checkPunchState('break_end', 'clock_out')).toBe(M.notClockedIn);
  });
  it('Clock Out', () => {
    expect(checkPunchState('clock_out', 'clock_in')).toBeNull();
    expect(checkPunchState('clock_out', 'break_end')).toBeNull();
    expect(checkPunchState('clock_out', 'break_start')).toBe(M.endBreakFirst);
    expect(checkPunchState('clock_out', null)).toBe(M.notClockedIn);
    expect(checkPunchState('clock_out', 'clock_out')).toBe(M.notClockedIn);
  });
});

describe('createPunchLock', () => {
  afterEach(() => vi.useRealTimers());

  it('a second tap while the first is saving is ignored; a normal later tap works', () => {
    const changes: boolean[] = [];
    const lock = createPunchLock((h) => changes.push(h));
    expect(lock.acquire()).toBe(true);
    expect(lock.acquire()).toBe(false); // rapid double tap
    expect(lock.acquire()).toBe(false); // triple tap
    lock.release();
    expect(lock.acquire()).toBe(true); // next real tap
    expect(changes).toEqual([true, false, true]);
  });

  it('an error releases the lock so the person can try again', () => {
    const lock = createPunchLock();
    lock.acquire();
    lock.release(); // the finally path
    expect(lock.isHeld()).toBe(false);
    expect(lock.acquire()).toBe(true);
  });

  it('after a successful save the lock stays held until release, or 15 s at most', () => {
    vi.useFakeTimers();
    const lock = createPunchLock();
    lock.acquire();
    lock.holdAfterSuccess();
    vi.advanceTimersByTime(14999);
    expect(lock.acquire()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(lock.isHeld()).toBe(false);
    expect(lock.acquire()).toBe(true);
  });

  it('release clears the safety timer and a double release is safe', () => {
    vi.useFakeTimers();
    const changes: boolean[] = [];
    const lock = createPunchLock((h) => changes.push(h));
    lock.acquire();
    lock.holdAfterSuccess(15000);
    lock.release();
    lock.release();
    expect(lock.acquire()).toBe(true);
    vi.advanceTimersByTime(20000); // the old timer must not unlock the new tap
    expect(lock.isHeld()).toBe(true);
    expect(changes).toEqual([true, false, true]);
  });
});

describe('newPunchId', () => {
  it('makes distinct v4 uuids', () => {
    const a = newPunchId(), b = newPunchId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('falls back when randomUUID is missing (older iPads)', () => {
    const orig = (globalThis.crypto as any).randomUUID;
    try {
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
      expect(newPunchId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: orig, configurable: true });
    }
  });
});

describe('isAlreadySavedError', () => {
  it('only a primary-key duplicate on time_punches counts', () => {
    expect(isAlreadySavedError({ code: '23505', message: 'duplicate key value violates unique constraint "time_punches_pkey"' })).toBe(true);
    expect(isAlreadySavedError({ code: '23505', message: 'duplicate key value violates unique constraint "other_key"' })).toBe(false);
    expect(isAlreadySavedError({ code: '42501', message: 'time_punches_pkey' })).toBe(false);
    expect(isAlreadySavedError(null)).toBe(false);
  });
});

/** A fake server: a table keyed by id, like time_punches with its primary key. */
function fakeServer() {
  const rows = new Map<string, Record<string, any>>();
  const insert = (row: Record<string, any>) => {
    if (rows.has(row.id)) {
      return { error: { code: '23505', message: 'duplicate key value violates unique constraint "time_punches_pkey"' } };
    }
    rows.set(row.id, row);
    return { error: null };
  };
  return { rows, insert };
}
const deps = (send: any, over: Partial<Parameters<typeof insertPunchOnce>[1]> = {}) => ({
  send, isPaired: () => true, repair: async () => true, isPairingDead: () => false, ...over,
});
const ROW = { user_id: 'u1', punch_type: 'clock_in', punch_time: '2026-12-10T17:00:07.123Z', location_id: 'l1', created_by: 'u1' };

describe('insertPunchOnce (retry-duplicate protection)', () => {
  it('a normal tap sends one insert with the row exactly as built plus an id', async () => {
    const s = fakeServer();
    const send = vi.fn(async (r: any) => s.insert(r));
    expect(await insertPunchOnce(ROW, deps(send))).toEqual({ error: null });
    expect(send).toHaveBeenCalledTimes(1);
    const sent = send.mock.calls[0][0];
    const { id, ...rest } = sent;
    expect(rest).toEqual(ROW);
    expect(typeof id).toBe('string');
    expect(s.rows.size).toBe(1);
  });

  it('first request lands but the reply is lost (timeout): the retry does NOT add a second row', async () => {
    const s = fakeServer();
    let n = 0;
    const send = vi.fn(async (r: any) => {
      n++;
      s.insert(r); // the server saves it...
      if (n === 1) throw new Error('Punch timed out'); // ...but the tablet never hears back
      return s.insert(r); // retry: same id -> primary-key duplicate
    });
    const repair = vi.fn(async () => true);
    const res = await insertPunchOnce(ROW, deps(send, { repair }));
    expect(res).toEqual({ error: null });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].id).toBe(send.mock.calls[1][0].id);
    expect(s.rows.size).toBe(1);
  });

  it('first request really failed (expired session): the retry saves exactly one row', async () => {
    const s = fakeServer();
    let n = 0;
    const send = vi.fn(async (r: any) => (++n === 1 ? { error: { message: 'JWT expired' } } : s.insert(r)));
    expect(await insertPunchOnce(ROW, deps(send))).toEqual({ error: null });
    expect(s.rows.size).toBe(1);
  });

  it('a duplicate on the first attempt is a real error (never silently "saved")', async () => {
    const send = vi.fn(async () => ({ error: { code: '23505', message: 'duplicate key value violates unique constraint "time_punches_pkey"' } }));
    const res = await insertPunchOnce({ ...ROW, id: 'x' }, deps(send));
    expect(res.error?.message).toContain('time_punches_pkey');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('other server errors pass through unchanged and are not retried', async () => {
    const send = vi.fn(async () => ({ error: { message: 'new row violates check constraint' } }));
    const res = await insertPunchOnce(ROW, deps(send));
    expect(res.error?.message).toBe('new row violates check constraint');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps the existing messages for offline / unpaired / removed tablets', async () => {
    const hang = vi.fn(async () => { throw new Error('timeout'); });
    expect((await insertPunchOnce(ROW, deps(hang, { isPaired: () => false }))).error?.message)
      .toBe('Could not reach the punch clock. Check the tablet’s internet and try again.');
    expect((await insertPunchOnce(ROW, deps(hang, { repair: async () => false, isPairingDead: () => true }))).error?.message)
      .toBe('This tablet was removed from CrooHQ. Tell a manager — your time will be added manually.');
    expect((await insertPunchOnce(ROW, deps(hang, { repair: async () => false }))).error?.message)
      .toBe('This tablet lost its connection to CrooHQ. Tell a manager — your time will be added manually.');
    expect((await insertPunchOnce(ROW, deps(hang))).error?.message)
      .toBe('Punch timed out. Check the tablet’s internet and try again.');
  });

  it('two separate taps get two different ids (a real second tap is saved)', async () => {
    const s = fakeServer();
    const send = vi.fn(async (r: any) => s.insert(r));
    await insertPunchOnce(ROW, deps(send));
    await insertPunchOnce(ROW, deps(send));
    expect(s.rows.size).toBe(2);
  });
});
