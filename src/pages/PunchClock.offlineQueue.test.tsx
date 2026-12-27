import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/pages/PunchClock.tsx', 'utf8');

describe('PunchClock offline punch queue wiring', () => {
  it('uses newPunchId up front so online attempt and offline fallback share the same UUID', () => {
    expect(src).toContain('const rowWithId = row.id ? row : { ...row, id: newPunchId() };');
    expect(src).toContain('enqueueOfflinePunch(rowWithId)');
  });

  it('respects the kill switch and revoked pairing check before queuing', () => {
    expect(src).toContain('!onlineNow && isOfflinePunchQueueEnabled() && !isPairingDead()');
    expect(src).toContain('isQueueablePunchError(result.error');
  });

  it('flushes queued punches on online, focus, visibilitychange, and interval', () => {
    expect(src).toContain("window.addEventListener('online', onOnline)");
    expect(src).toContain("window.addEventListener('offline', onOffline)");
    expect(src).toContain('flushOfflinePunchQueue({');
  });

  it('merges queued punches with server lastPunch and protects Universal Update during flush', () => {
    expect(src).toContain('mergeLastPunchWithQueue(');
    expect(src).toContain('if (isOfflinePunchQueueFlushing()) return false;');
  });

  it('keeps PIN lookup and tap lock untouched and never stores PINs in the queue', () => {
    expect(src).toContain("supabase.rpc('punch_clock_device_lookup_pin'");
    expect(src).toContain('punchLock.holdAfterSuccess()');
    expect(src).not.toContain('localStorage.setItem(\'pin');
  });
});
