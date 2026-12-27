import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  enqueueOfflinePunch,
  flushOfflinePunchQueue,
  getOfflinePunchCount,
  isOfflinePunchQueueEnabled,
  isQueueablePunchError,
  mergeLastPunchWithQueue,
  OFFLINE_PUNCH_DISABLE_KEY,
  OFFLINE_PUNCH_QUEUE_STORAGE_KEY,
  readFailedOfflinePunches,
  readOfflinePunchQueue,
  sanitizeOfflinePunchRow,
  setOfflinePunchQueueDisabled,
  type StorageLike,
} from './offlinePunchQueue';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

const baseRow = (overrides: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'user-1',
  shift_id: 'shift-1',
  punch_type: 'clock_in' as const,
  punch_time: '2026-12-27T14:00:00.000Z',
  location_id: 'loc-misty',
  created_by: 'user-1',
  ...overrides,
});

describe('offlinePunchQueue', () => {
  let storage: StorageLike;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it('stores punches in FIFO order with original punch_time and deduplicates by id', () => {
    const r1 = baseRow({ id: 'id-1', punch_type: 'clock_in', punch_time: '2026-12-27T14:00:00.000Z' });
    const r2 = baseRow({ id: 'id-2', punch_type: 'break_start', punch_time: '2026-12-27T16:30:00.000Z', notes: '30 minute unpaid break' });
    const r3 = baseRow({ id: 'id-1', punch_type: 'clock_in', punch_time: '2026-12-27T14:05:00.000Z' }); // duplicate id

    enqueueOfflinePunch(r1, storage, '2026-12-27T14:00:01.000Z');
    enqueueOfflinePunch(r2, storage, '2026-12-27T16:30:01.000Z');
    const dup = enqueueOfflinePunch(r3, storage, '2026-12-27T14:05:01.000Z');

    expect(dup.count).toBe(2);
    const items = readOfflinePunchQueue(storage);
    expect(items.map((i) => i.id)).toEqual(['id-1', 'id-2']);
    expect(items[0].row.punch_time).toBe('2026-12-27T14:00:00.000Z');
    expect(items[1].row.punch_time).toBe('2026-12-27T16:30:00.000Z');
    expect(items[1].row.notes).toBe('30 minute unpaid break');
  });

  it('never stores PINs or unexpected fields in localStorage', () => {
    const sanitized = sanitizeOfflinePunchRow({
      ...baseRow(),
      pin: '123456',
      employee_pin: '654321',
      access_token: 'secret-token',
    });
    expect(Object.keys(sanitized)).not.toContain('pin');
    expect(Object.keys(sanitized)).not.toContain('employee_pin');
    expect(Object.keys(sanitized)).not.toContain('access_token');
    expect(JSON.stringify(sanitized)).not.toContain('123456');
    expect(JSON.stringify(sanitized)).not.toContain('secret-token');
  });

  it('replays queued punches strictly in FIFO order, preserving original punch_time and UUID', async () => {
    enqueueOfflinePunch(baseRow({ id: 'p-1', punch_type: 'clock_in', punch_time: '2026-12-27T14:00:00.000Z' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'p-2', punch_type: 'break_start', punch_time: '2026-12-27T16:00:00.000Z' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'p-3', punch_type: 'break_end', punch_time: '2026-12-27T16:30:00.000Z' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'p-4', punch_type: 'clock_out', punch_time: '2026-12-27T22:00:00.000Z' }), storage);

    const received: Array<{ id: unknown; punch_type: unknown; punch_time: unknown }> = [];
    const res = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => true,
      send: async (row) => {
        received.push({ id: row.id, punch_type: row.punch_type, punch_time: row.punch_time });
        return { error: null };
      },
    });

    expect(res).toEqual({ sent: 4, remaining: 0, permanentlyFailed: 0, stoppedOnError: null });
    expect(received).toEqual([
      { id: 'p-1', punch_type: 'clock_in', punch_time: '2026-12-27T14:00:00.000Z' },
      { id: 'p-2', punch_type: 'break_start', punch_time: '2026-12-27T16:00:00.000Z' },
      { id: 'p-3', punch_type: 'break_end', punch_time: '2026-12-27T16:30:00.000Z' },
      { id: 'p-4', punch_type: 'clock_out', punch_time: '2026-12-27T22:00:00.000Z' },
    ]);
    expect(getOfflinePunchCount(storage)).toBe(0);
  });

  it('treats 23505 time_punches_pkey on replay as already saved (no duplicates)', async () => {
    enqueueOfflinePunch(baseRow({ id: 'already-landed-uuid', punch_time: '2026-12-27T14:00:00.000Z' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'second-uuid', punch_type: 'clock_out', punch_time: '2026-12-27T18:00:00.000Z' }), storage);

    const repair = vi.fn(async () => true);
    const seenIds: string[] = [];
    const res = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair,
      send: async (row) => {
        seenIds.push(String(row.id));
        if (row.id === 'already-landed-uuid') {
          return {
            error: {
              code: '23505',
              message: 'duplicate key value violates unique constraint "time_punches_pkey"',
              details: 'Key (id)=(already-landed-uuid) already exists.',
            },
          };
        }
        return { error: null };
      },
    });

    expect(res).toEqual({ sent: 2, remaining: 0, permanentlyFailed: 0, stoppedOnError: null });
    expect(seenIds).toEqual(['already-landed-uuid', 'second-uuid']);
    expect(repair).not.toHaveBeenCalled();
  });

  it('stops on transient failure to preserve FIFO order, then resumes when online', async () => {
    enqueueOfflinePunch(baseRow({ id: 'p-1', punch_type: 'clock_in' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'p-2', punch_type: 'clock_out' }), storage);

    let failFirst = true;
    const sentTypes: string[] = [];
    const send = async (row: Record<string, unknown>) => {
      if (failFirst) {
        return { error: { message: 'TypeError: Failed to fetch' } };
      }
      sentTypes.push(String(row.punch_type));
      return { error: null };
    };

    const r1 = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => false,
      send,
    });

    expect(r1.sent).toBe(0);
    expect(r1.remaining).toBe(2);
    expect(sentTypes).toEqual([]);
    expect(readOfflinePunchQueue(storage)[0].attempts).toBe(1);

    failFirst = false;
    const r2 = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => true,
      send,
    });

    expect(r2).toEqual({ sent: 2, remaining: 0, permanentlyFailed: 0, stoppedOnError: null });
    expect(sentTypes).toEqual(['clock_in', 'clock_out']);
  });

  it('single-flight guard prevents concurrent flushes from sending the same punch twice', async () => {
    enqueueOfflinePunch(baseRow({ id: 'p-single' }), storage);

    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const send = vi.fn(async () => {
      await gate;
      return { error: null };
    });

    const deps = {
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => true,
      send,
    };

    const f1 = flushOfflinePunchQueue(deps);
    const f2 = flushOfflinePunchQueue(deps);
    release();
    const [res1, res2] = await Promise.all([f1, f2]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(res1.sent).toBe(1);
    expect(res2.sent).toBe(1);
  });

  it('moves permanent DB errors to dead-letter list so other employees are not blocked', async () => {
    enqueueOfflinePunch(baseRow({ id: 'bad-fk', user_id: 'deleted-user' }), storage);
    enqueueOfflinePunch(baseRow({ id: 'good-row', user_id: 'user-2' }), storage);

    const res = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => true,
      send: async (row) => {
        if (row.id === 'bad-fk') {
          return { error: { code: '23503', message: 'insert or update on table "time_punches" violates foreign key constraint' } };
        }
        return { error: null };
      },
    });

    expect(res).toEqual({ sent: 1, remaining: 0, permanentlyFailed: 1, stoppedOnError: null });
    expect(readFailedOfflinePunches(storage).map((f) => f.id)).toEqual(['bad-fk']);
  });

  it('respects the per-tablet disable kill switch', async () => {
    expect(isOfflinePunchQueueEnabled(storage)).toBe(true);
    setOfflinePunchQueueDisabled(true, storage);
    expect(storage.getItem(OFFLINE_PUNCH_DISABLE_KEY)).toBe('true');
    expect(isOfflinePunchQueueEnabled(storage)).toBe(false);

    enqueueOfflinePunch(baseRow({ id: 'p-1' }), storage);
    const send = vi.fn(async () => ({ error: null }));
    const res = await flushOfflinePunchQueue({
      storage,
      isOnline: () => true,
      isPaired: () => true,
      isPairingDead: () => false,
      repair: async () => true,
      send,
    });
    expect(send).not.toHaveBeenCalled();
    expect(res.remaining).toBe(1);

    setOfflinePunchQueueDisabled(false, storage);
    expect(isOfflinePunchQueueEnabled(storage)).toBe(true);
  });

  it('merges queued punches with server lastPunch so local state stays accurate before sync', () => {
    const now = new Date('2026-12-27T17:00:00.000Z');
    const serverLast = {
      id: 'srv-1',
      punch_type: 'clock_in',
      punch_time: '2026-12-27T14:00:00.000Z',
      shift_id: 'shift-1',
    };
    enqueueOfflinePunch(
      baseRow({ id: 'q-break', punch_type: 'break_start', punch_time: '2026-12-27T16:30:00.000Z', notes: '30 minute unpaid break' }),
      storage,
    );

    const merged = mergeLastPunchWithQueue(serverLast, 'user-1', 'loc-misty', { storage, now });
    expect(merged?.id).toBe('q-break');
    expect(merged?.punch_type).toBe('break_start');

    // Different user does not see user-1's queued punch
    const other = mergeLastPunchWithQueue(null, 'user-2', 'loc-misty', { storage, now });
    expect(other).toBeNull();
  });

  it('classifies queueable transient errors vs non-queueable errors accurately', () => {
    expect(isQueueablePunchError({ message: 'TypeError: Failed to fetch' })).toBe(true);
    expect(isQueueablePunchError({ message: 'Punch timed out. Check the tablet’s internet and try again.' })).toBe(true);
    expect(isQueueablePunchError({ message: 'Could not reach the punch clock. Check the tablet’s internet and try again.' })).toBe(true);
    expect(isQueueablePunchError({ message: 'anything' }, { isOnline: false })).toBe(true);
    expect(isQueueablePunchError({ message: 'Failed to fetch' }, { isPairingDead: true })).toBe(false);
    expect(isQueueablePunchError({ message: 'This tablet was removed from CrooHQ.' })).toBe(false);
    expect(isQueueablePunchError({ code: '23503', message: 'violates foreign key constraint' })).toBe(false);
    expect(isQueueablePunchError({ code: '42501', message: 'new row violates row-level security policy' })).toBe(false);
  });

  it('handles corrupted localStorage JSON gracefully without throwing', () => {
    storage.setItem(OFFLINE_PUNCH_QUEUE_STORAGE_KEY, '{broken json');
    expect(readOfflinePunchQueue(storage)).toEqual([]);
  });
});
