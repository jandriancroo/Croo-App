import React from 'react';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  sessionUserId: 'device-user-1' as string | null,
  inserts: [] as any[],
  insertError: null as any,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: db.sessionUserId ? { user: { id: db.sessionUserId } } : null },
      }),
    },
    from: (table: string) => ({
      insert: async (row: any) => {
        db.inserts.push({ table, row });
        return { error: db.insertError };
      },
    }),
  },
}));

import {
  PunchClockErrorBoundary,
  punchClockReload,
  RELOAD_TS_KEY,
  PENDING_LOG_KEY,
  PUNCH_CLOCK_CRASH_TAG,
} from './PunchClockErrorBoundary';

function Boom({ message = 'boom' }: { message?: string }): React.ReactElement {
  throw new Error(message);
}

const REACT_300 =
  'Minified React error #300; visit https://reactjs.org/docs/error-decoder.html?invariant=300 for the full message';

let reloadSpy: ReturnType<typeof vi.spyOn>;
let consoleSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  db.sessionUserId = 'device-user-1';
  db.inserts = [];
  db.insertError = null;
  reloadSpy = vi.spyOn(punchClockReload, 'run').mockImplementation(() => {});
  consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  reloadSpy.mockRestore();
  consoleSpy.mockRestore();
});

async function flushAsync() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('PunchClockErrorBoundary', () => {
  it('renders children normally when no error occurs', () => {
    render(
      <PunchClockErrorBoundary>
        <div>PIN screen</div>
      </PunchClockErrorBoundary>,
    );
    expect(screen.getByText('PIN screen')).toBeInTheDocument();
    expect(document.querySelector('[data-punch-clock-crash-guard]')).toBeNull();
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('catches React #300, logs componentStack, and reloads once on the first crash', async () => {
    localStorage.setItem('currentLocationId', 'loc-123');
    render(
      <PunchClockErrorBoundary>
        <Boom message={REACT_300} />
      </PunchClockErrorBoundary>,
    );

    // Readable fallback, not a blank screen, while the reload is pending.
    expect(screen.getByText('Punch clock hit a snag')).toBeInTheDocument();
    expect(screen.getByText('Reloading punch clock…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload punch clock' })).toBeInTheDocument();

    await flushAsync();
    expect(db.inserts).toHaveLength(1);
    const { table, row } = db.inserts[0];
    expect(table).toBe('client_debug_logs');
    expect(row.tag).toBe(PUNCH_CLOCK_CRASH_TAG);
    expect(row.user_id).toBe('device-user-1');
    expect(row.location_id).toBe('loc-123');
    expect(row.payload.message).toContain('#300');
    expect(row.payload.react_error_code).toBe('300');
    expect(row.payload.componentStack).toEqual(expect.stringContaining('Boom'));
    expect(row.payload).toHaveProperty('stack');
    expect(row.payload).toHaveProperty('route');
    expect(row.payload).toHaveProperty('build');
    expect(['pwa', 'browser', 'native']).toContain(row.payload.shell);
    expect(row.payload.auto_reload).toBe(true);
    // Sent, so nothing is left queued on the device.
    expect(localStorage.getItem(PENDING_LOG_KEY)).toBeNull();

    expect(reloadSpy).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(Number(sessionStorage.getItem(RELOAD_TS_KEY))).toBeGreaterThan(0);
  });

  it('logs with a null location_id and keeps the log until a signed-in session exists', async () => {
    db.sessionUserId = null; // anonymous / session not restored
    render(
      <PunchClockErrorBoundary>
        <Boom message={REACT_300} />
      </PunchClockErrorBoundary>,
    );
    await flushAsync();
    expect(db.inserts).toHaveLength(0);
    const pending = JSON.parse(localStorage.getItem(PENDING_LOG_KEY) || '[]');
    expect(pending).toHaveLength(1);
    expect(pending[0].location_id).toBeNull();
    expect(pending[0].payload.componentStack).toEqual(expect.stringContaining('Boom'));

    // Reload happens; session is restored; the boundary mounts again and sends the saved crash.
    cleanup();
    db.sessionUserId = 'device-user-2';
    render(
      <PunchClockErrorBoundary>
        <div>PIN screen</div>
      </PunchClockErrorBoundary>,
    );
    await flushAsync();
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0].row.user_id).toBe('device-user-2');
    expect(db.inserts[0].row.payload.componentStack).toEqual(expect.stringContaining('Boom'));
    expect(localStorage.getItem(PENDING_LOG_KEY)).toBeNull();
  });

  it('does not reload again on a second crash inside the 30s cooldown, and the manual button reloads', async () => {
    sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now() - 5_000));
    render(
      <PunchClockErrorBoundary>
        <Boom message={REACT_300} />
      </PunchClockErrorBoundary>,
    );
    expect(screen.getByText('Punch clock hit a snag')).toBeInTheDocument();
    expect(screen.queryByText('Reloading punch clock…')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(reloadSpy).not.toHaveBeenCalled();

    await flushAsync();
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0].row.payload.auto_reload).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Reload punch clock' }));
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('allows an automatic reload again once the cooldown has passed', () => {
    sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now() - 31_000));
    render(
      <PunchClockErrorBoundary>
        <Boom />
      </PunchClockErrorBoundary>,
    );
    expect(screen.getByText('Reloading punch clock…')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('never auto-reloads when the cooldown cannot be recorded (sessionStorage blocked)', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string) {
      if (key === RELOAD_TS_KEY) throw new Error('blocked');
    });
    render(
      <PunchClockErrorBoundary>
        <Boom />
      </PunchClockErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: 'Reload punch clock' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(reloadSpy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
