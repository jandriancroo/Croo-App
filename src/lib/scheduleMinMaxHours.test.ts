import { describe, expect, it } from 'vitest';
import {
  AVAILABILITY_PREFERENCES_ROUTE,
  hasNoMinMax,
  hoursNote,
  hoursStatus,
  rangeBarGeometry,
} from './scheduleMinMaxHours';

describe('hoursStatus', () => {
  it('is green inside the range, inclusive of min and max', () => {
    expect(hoursStatus(32.5, 25, 35)).toBe('green');
    expect(hoursStatus(25, 25, 35)).toBe('green');
    expect(hoursStatus(35, 25, 35)).toBe('green');
  });
  it('is red over max and amber under min', () => {
    expect(hoursStatus(35, 20, 32)).toBe('red');
    expect(hoursStatus(33, 36, 40)).toBe('amber');
  });
  it('is gray (none) only when neither min nor max is set', () => {
    expect(hoursStatus(0, null, null)).toBe('none');
    expect(hoursStatus(0, undefined, undefined)).toBe('none');
  });
  it('checks only the bound that is set', () => {
    expect(hoursStatus(10, 20, null)).toBe('amber');
    expect(hoursStatus(30, 20, null)).toBe('green');
    expect(hoursStatus(45, null, 40)).toBe('red');
    expect(hoursStatus(30, null, 40)).toBe('green');
  });
  it('accepts numeric strings from the database', () => {
    expect(hoursStatus(35, '20', '32')).toBe('red');
    expect(hasNoMinMax('20', null)).toBe(false);
  });
});

describe('hasNoMinMax', () => {
  it('is true only when both are unset', () => {
    expect(hasNoMinMax(null, null)).toBe(true);
    expect(hasNoMinMax(null, 30)).toBe(false);
    expect(hasNoMinMax(10, null)).toBe(false);
  });
});

describe('hoursNote', () => {
  it('matches the mockup wording', () => {
    expect(hoursNote(32.5, 25, 35)).toBe('7.5 hrs above min · 2.5 hrs under max');
    expect(hoursNote(35, 20, 32)).toBe('3.0 hrs over max');
    expect(hoursNote(33, 36, 40)).toBe('3.0 hrs under min');
    expect(hoursNote(0, null, null)).toBe('');
  });
});

describe('rangeBarGeometry', () => {
  it('keeps every marker inside the bar', () => {
    const g = rangeBarGeometry(35, 20, 32);
    for (const p of [g.scheduledPct, g.minPct!, g.maxPct!]) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(100);
    }
    expect(g.maxPct!).toBeLessThan(g.scheduledPct);
  });
  it('handles all zeros without dividing by zero', () => {
    const g = rangeBarGeometry(0, null, null);
    expect(g.scheduledPct).toBe(0);
    expect(Number.isFinite(g.scale)).toBe(true);
  });
});

describe('route', () => {
  it('points at the Availability page route', () => {
    expect(AVAILABILITY_PREFERENCES_ROUTE).toBe('/availability');
  });
});
