import { describe, expect, it } from 'vitest';
import { themeTiming, themeDetailsLabel, shortDate, endFromDuration, buildScheduleWindow, draftFromTheme, activeThemeId } from './punchClockSettings';

const LA = 'America/Los_Angeles';

describe('punch clock settings helpers', () => {
  it('no window (or the legacy 2000-2099 sentinel) reads as Always Active', () => {
    expect(themeTiming({ start_at: null, end_at: null })).toBe('always');
    expect(themeTiming({ start_at: '2000-01-01T00:00:00Z', end_at: '2099-12-31T00:00:00Z' })).toBe('always');
    expect(themeTiming({ start_at: '2027-01-05T08:00:00Z', end_at: '2027-01-08T08:00:00Z' })).toBe('scheduled');
  });

  it('scheduled label is "Scheduled — Jan 5" using the store time zone date', () => {
    // 2027-01-05 00:00 in LA = 08:00Z
    expect(themeDetailsLabel({ start_at: '2027-01-05T08:00:00Z', end_at: '2027-01-08T08:00:00Z' }, LA)).toBe('Scheduled — Jan 5');
    // 2027-01-05 03:00Z is still Jan 4 in LA
    expect(themeDetailsLabel({ start_at: '2027-01-05T03:00:00Z', end_at: '2027-01-08T08:00:00Z' }, LA)).toBe('Scheduled — Jan 4');
    expect(themeDetailsLabel({ start_at: '2027-01-05T03:00:00Z', end_at: '2027-01-08T08:00:00Z' }, 'America/New_York')).toBe('Scheduled — Jan 4');
    expect(themeDetailsLabel({ start_at: null, end_at: null }, LA)).toBe('Always Active');
    expect(shortDate('2026-12-25')).toBe('Dec 25');
  });

  it('quick durations set the end from the start', () => {
    expect(endFromDuration('2027-01-05', '09:00', '24h')).toEqual({ date: '2027-01-06', time: '09:00' });
    expect(endFromDuration('2027-01-05', '09:00', '3d')).toEqual({ date: '2027-01-08', time: '09:00' });
    expect(endFromDuration('2027-01-05', '09:00', '5d')).toEqual({ date: '2027-01-10', time: '09:00' });
    expect(endFromDuration('2027-01-05', '09:00', 'custom')).toBeNull();
    expect(endFromDuration('', '09:00', '3d')).toBeNull();
  });

  it('schedule window is built in the store time zone and validated', () => {
    expect(buildScheduleWindow({ startDate: '2027-01-05', startTime: '00:00', endDate: '2027-01-08', endTime: '23:59' }, LA))
      .toEqual({ ok: true, start_at: '2027-01-05T08:00:00.000Z', end_at: '2027-01-09T07:59:00.000Z' });
    expect(buildScheduleWindow({ startDate: '2027-01-05', startTime: '00:00', endDate: '', endTime: '23:59' }, LA)).toMatchObject({ ok: false });
    expect(buildScheduleWindow({ startDate: '2027-01-05', startTime: '10:00', endDate: '2027-01-05', endTime: '09:00' }, LA))
      .toEqual({ ok: false, error: 'End date must be after the start date' });
  });

  it('a saved theme round-trips into a draft in the store wall clock', () => {
    expect(draftFromTheme({ start_at: '2027-01-05T08:00:00.000Z', end_at: '2027-01-09T07:59:00.000Z' }, LA))
      .toEqual({ startDate: '2027-01-05', startTime: '00:00', endDate: '2027-01-08', endTime: '23:59' });
    expect(draftFromTheme({ start_at: null, end_at: null }, LA).startDate).toBe('');
  });

  it('active theme comes from the saved value only, never first-in-list', () => {
    const themes = [{ id: 'a', name: 'Nature & Random Facts' }, { id: 'b', name: 'Historical & Wise Quotes' }];
    expect(activeThemeId('b', themes)).toBe('b');
    expect(activeThemeId(null, themes)).toBeNull();
    expect(activeThemeId('gone', themes)).toBeNull();
    expect(activeThemeId('historical_quotes', themes)).toBe('b');
  });
});
