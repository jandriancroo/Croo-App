import { describe, expect, it } from 'vitest';
import { pinStillActive } from './pinExpiry';

const now = Date.parse('2027-01-31T00:00:00Z');
describe('pinStillActive', () => {
  it('keeps a pin under 14 days old and drops it at 14', () => {
    expect(pinStillActive(true, '2027-01-18T00:00:00Z', '2026-01-01T00:00:00Z', now)).toBe(true);
    expect(pinStillActive(true, '2027-01-17T00:00:00Z', '2026-01-01T00:00:00Z', now)).toBe(false);
  });
  it('falls back to the post date, and never pins an unpinned post', () => {
    expect(pinStillActive(true, null, '2027-01-30T00:00:00Z', now)).toBe(true);
    expect(pinStillActive(false, '2027-01-30T00:00:00Z', '2027-01-30T00:00:00Z', now)).toBe(false);
  });
});
