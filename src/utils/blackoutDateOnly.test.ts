// Regression: Store Settings blackout dates shifted one day early on load in US time zones.
process.env.TZ = 'America/New_York';

import { describe, it, expect } from 'vitest';
import { format } from 'date-fns';
import { parseDateOnly, formatDateOnly } from './timezoneUtils';

describe('blackout dates as plain calendar dates (America/New_York)', () => {
  it('runs in America/New_York', () => {
    expect(new Date(2026, 11, 24).getTimezoneOffset()).toBe(300);
  });

  it('shows the saved calendar day, not the day before', () => {
    const d = parseDateOnly('2026-12-24');
    expect(format(d, 'MMM d, yyyy')).toBe('Dec 24, 2026');
    expect(formatDateOnly(d)).toBe('2026-12-24');
  });

  it('round trips a list unchanged through load and save', () => {
    const saved = ['2026-12-24', '2026-12-31', '2027-01-01'];
    const loaded = saved.map(parseDateOnly);
    expect(loaded.map(d => format(d, 'MMM d, yyyy'))).toEqual(['Dec 24, 2026', 'Dec 31, 2026', 'Jan 1, 2027']);
    expect(loaded.map(formatDateOnly)).toEqual(saved);
  });

  it('stays stable across repeated load/save cycles', () => {
    let rows = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-31', '2027-01-01'];
    for (let i = 0; i < 3; i++) rows = rows.map(parseDateOnly).map(formatDateOnly);
    expect(rows).toEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-31', '2027-01-01']);
  });

  it('contrast: the old new Date(string) parse gave the previous day here', () => {
    const old = new Date('2026-12-24');
    expect(format(old, 'MMM d, yyyy')).toBe('Dec 23, 2026');
    expect(formatDateOnly(old)).toBe('2026-12-23');
  });
});
