import { describe, expect, it } from 'vitest';
import { isClockedInFromPunches, whileYouWereGoneAlerts } from './whileYouWereGone';

const DDM = 'org-ddm', HEMET = 'org-hemet';
const items = [
  { id: 'held-ddm', held: true, seen_at: null, location_id: 'loc-ddm' },
  { id: 'not-held', held: false, seen_at: null, location_id: 'loc-hemet' },
  { id: 'held-seen', held: true, seen_at: '2026-12-26T10:00:00Z', location_id: 'loc-ddm' },
  { id: 'held-hemet', held: true, seen_at: null, location_id: 'loc-hemet' },
];
const orgs = new Map<string, string | null>([['loc-ddm', DDM], ['loc-hemet', HEMET]]);

describe('While you were gone popup (#4)', () => {
  it('never shows where do-not-disturb is off, even with unseen alerts', () => {
    expect(whileYouWereGoneAlerts(items, { dndOnHere: false, clockedIn: true, dndOrgIds: new Set([DDM]), orgByLocation: orgs })).toEqual([]);
  });

  it('does not show while the person is off the clock', () => {
    expect(whileYouWereGoneAlerts(items, { dndOnHere: true, clockedIn: false, dndOrgIds: new Set([DDM]), orgByLocation: orgs })).toEqual([]);
  });

  it('after clock-in shows only unseen held alerts from stores where do-not-disturb is on', () => {
    const shown = whileYouWereGoneAlerts(items, { dndOnHere: true, clockedIn: true, dndOrgIds: new Set([DDM]), orgByLocation: orgs });
    expect(shown.map((i) => i.id)).toEqual(['held-ddm']);
  });

  it('clocked in = latest clock-in in 24h with no clock-out after it', () => {
    const now = Date.parse('2026-12-26T20:00:00Z');
    expect(isClockedInFromPunches([{ punch_type: 'clock_in', punch_time: '2026-12-26T17:00:00Z' }], now)).toBe(true);
    expect(isClockedInFromPunches([
      { punch_type: 'clock_in', punch_time: '2026-12-26T17:00:00Z' },
      { punch_type: 'break_start', punch_time: '2026-12-26T19:00:00Z' },
    ], now)).toBe(true);
    expect(isClockedInFromPunches([
      { punch_type: 'clock_in', punch_time: '2026-12-26T17:00:00Z' },
      { punch_type: 'clock_out', punch_time: '2026-12-26T19:30:00Z' },
    ], now)).toBe(false);
    expect(isClockedInFromPunches([], now)).toBe(false);
  });
});
