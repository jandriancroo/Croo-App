import { describe, it, expect } from 'vitest';
import { getSafeCountShiftForTimestamp, pickSafeCountShift } from './cashLogBusinessDay';

const TZ = 'America/Los_Angeles';
// December = PST (UTC-8)
const la = (d: string, hm: string) => new Date(`${d}T${hm}:00-08:00`);

describe('getSafeCountShiftForTimestamp', () => {
  it('12:07 AM after a 10 PM close is the prior day PM', () => {
    expect(getSafeCountShiftForTimestamp(la('2026-12-06', '00:07'), TZ, '22:00')).toEqual({ businessDate: '2026-12-05', shift: 'PM' });
  });
  it('11:21 AM is same-day AM', () => {
    expect(getSafeCountShiftForTimestamp(la('2026-12-06', '11:21'), TZ, '22:00')).toEqual({ businessDate: '2026-12-06', shift: 'AM' });
  });
  it('10:37 PM is same-day PM', () => {
    expect(getSafeCountShiftForTimestamp(la('2026-12-06', '22:37'), TZ, '22:00')).toEqual({ businessDate: '2026-12-06', shift: 'PM' });
  });
  it('daytime close (20:00) does not roll back after midnight', () => {
    expect(getSafeCountShiftForTimestamp(la('2026-12-06', '00:30'), TZ, '20:00').businessDate).toBe('2026-12-06');
  });
});

describe('pickSafeCountShift', () => {
  it('falls back to the other open slot', () => {
    expect(pickSafeCountShift('AM', ['AM'])).toBe('PM');
    expect(pickSafeCountShift('PM', ['PM'])).toBe('AM');
  });
  it('keeps the suggestion when open or when both are taken', () => {
    expect(pickSafeCountShift('PM', ['AM'])).toBe('PM');
    expect(pickSafeCountShift('AM', ['AM', 'PM'])).toBe('AM');
  });
});
