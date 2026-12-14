import { describe, expect, it, vi } from 'vitest';
import {
  activeScheduledTemplate, dateTimeInTimezone, fetchPunchClockThemeData, resolvePunchClockTheme, themeSignature,
  type PunchClockThemeData, type ThemeTemplateRow,
} from './punchClockTheme';

const tpl = (over: Partial<ThemeTemplateRow>): ThemeTemplateRow => ({
  id: 'x', background_url: null, overlay_text: null, text_color: '#FFFFFF', background_urls: [], overlay_texts: [],
  text_shadow: false, text_position: 'overlay', slide_duration: 10, start_at: null, end_at: null, is_active: true,
  updated_at: '2026-12-01T00:00:00Z', ...over,
});

const DEFAULT = tpl({ id: 'default', background_urls: ['d1.jpg', 'd2.jpg'], overlay_texts: ['hi', 'yo'], slide_duration: 8 });
const XMAS = tpl({ id: 'xmas', background_url: 'xmas.jpg', overlay_text: 'Merry', start_at: '2026-12-20T08:00:00Z', end_at: '2026-12-26T07:59:00Z', text_position: 'below' });
const settings = (id: string | null) => ({
  punch_clock_background_url: id, punch_clock_overlay_text: 'Welcome', punch_clock_text_color: '#000000',
  punch_clock_text_shadow: true, birthday_events_enabled: true,
});
const data = (over: Partial<PunchClockThemeData> = {}): PunchClockThemeData => ({
  settings: settings('default'), templates: [DEFAULT, XMAS], defaultTemplate: null, ...over,
});
const at = (iso: string) => Date.parse(iso);

describe('scheduled theme = temporary takeover', () => {
  it('before the window the saved default shows', () => {
    const r = resolvePunchClockTheme(data(), at('2026-12-19T12:00:00Z'));
    expect(r.source).toBe('default');
    expect(r.themeId).toBe('default');
    expect(r.background).toBe('custom_multi');
    expect(r.backgroundUrls).toEqual(['d1.jpg', 'd2.jpg']);
    expect(r.slideDuration).toBe(8);
  });

  it('inside the window the scheduled theme shows, with its end time', () => {
    const r = resolvePunchClockTheme(data(), at('2026-12-22T12:00:00Z'));
    expect(r).toMatchObject({ source: 'scheduled', themeId: 'xmas', background: 'xmas.jpg', overlayText: 'Merry', backgroundUrls: [], textPosition: 'below', activeUntil: XMAS.end_at });
  });

  it('after the window ends it reverts to the saved default by itself (same data, later minute)', () => {
    const d = data();
    const during = resolvePunchClockTheme(d, at('2026-12-26T07:58:00Z'));
    const after = resolvePunchClockTheme(d, at('2026-12-26T08:00:00Z'));
    expect(during.themeId).toBe('xmas');
    expect(after.themeId).toBe('default');
    expect(themeSignature(during)).not.toBe(themeSignature(after));
  });

  it('the screen only re-applies when the minute actually changes what shows', () => {
    const d = data();
    expect(themeSignature(resolvePunchClockTheme(d, at('2026-12-19T12:00:00Z'))))
      .toBe(themeSignature(resolvePunchClockTheme(d, at('2026-12-19T12:01:00Z'))));
  });

  it('a theme with only one end set, or switched off, never takes over', () => {
    const half = tpl({ id: 'half', start_at: '2026-12-01T00:00:00Z', end_at: null });
    const off = tpl({ id: 'off', start_at: '2026-12-01T00:00:00Z', end_at: '2027-01-01T00:00:00Z', is_active: false });
    const nul = tpl({ id: 'nul', start_at: '2026-12-01T00:00:00Z', end_at: '2027-01-01T00:00:00Z', is_active: null });
    expect(activeScheduledTemplate([half, off, nul], at('2026-12-15T00:00:00Z'))).toBeNull();
  });

  it('two live windows: the later start wins, then the newer edit', () => {
    const a = tpl({ id: 'a', start_at: '2026-12-01T00:00:00Z', end_at: '2027-01-01T00:00:00Z' });
    const b = tpl({ id: 'b', start_at: '2026-12-10T00:00:00Z', end_at: '2027-01-01T00:00:00Z' });
    const c = tpl({ id: 'c', start_at: '2026-12-10T00:00:00Z', end_at: '2027-01-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' });
    expect(activeScheduledTemplate([a, b, c], at('2026-12-15T00:00:00Z'))?.id).toBe('c');
  });
});

describe('saved default theme', () => {
  it('built-in key uses the settings text and colors', () => {
    const r = resolvePunchClockTheme(data({ settings: settings('historical_quotes') }), at('2026-12-01T00:00:00Z'));
    expect(r).toMatchObject({ source: 'builtin', background: 'historical_quotes', overlayText: 'Welcome', textColor: '#000000', textShadow: true, backgroundUrls: [] });
  });
  it('no settings row = the starting state (nature)', () => {
    const r = resolvePunchClockTheme(data({ settings: null, templates: [] }), 0);
    expect(r.background).toBeNull();
    expect(r.source).toBe('builtin');
  });
  it('deleted saved theme falls back to nature', () => {
    expect(resolvePunchClockTheme(data({ settings: settings('gone'), templates: [] }), 0).background).toBe('nature_facts');
  });
  it('saved theme found by id outside this store still shows', () => {
    const r = resolvePunchClockTheme(data({ settings: settings('far'), templates: [], defaultTemplate: tpl({ id: 'far', background_url: 'far.jpg' }) }), 0);
    expect(r.background).toBe('far.jpg');
  });
  it('switching from a slide theme to a single image clears the old slides', () => {
    const r = resolvePunchClockTheme(data({ settings: settings('single'), templates: [tpl({ id: 'single', background_url: 's.jpg' })] }), 0);
    expect(r.backgroundUrls).toEqual([]);
    expect(r.overlayTexts).toEqual([]);
  });
});

describe('fetchPunchClockThemeData', () => {
  function client(rows: Record<string, { data: unknown; error: unknown }>) {
    const calls: string[] = [];
    const from = vi.fn((table: string) => {
      const c: any = { _eq: [] as string[] };
      c.select = () => c;
      c.eq = (col: string, v: string) => { c._eq.push(col + '=' + v); return c; };
      const key = () => table + ':' + c._eq.join('&');
      c.maybeSingle = async () => { calls.push(key()); return rows[key()] ?? { data: null, error: null }; };
      c.then = (res: any, rej: any) => { calls.push(key()); return Promise.resolve(rows[key()] ?? { data: [], error: null }).then(res, rej); };
      return c;
    });
    return { client: { from }, calls };
  }
  it('reads settings + this store\'s themes, and the saved theme by id only when it is not among them', async () => {
    const { client: c, calls } = client({
      'location_settings:location_id=L': { data: settings('far'), error: null },
      'punch_clock_templates:location_id=L': { data: [XMAS], error: null },
      'punch_clock_templates:id=far': { data: tpl({ id: 'far' }), error: null },
    });
    const d = await fetchPunchClockThemeData(c, 'L');
    expect(d.templates.map((t) => t.id)).toEqual(['xmas']);
    expect(d.defaultTemplate?.id).toBe('far');
    expect(calls.sort()).toEqual(['location_settings:location_id=L', 'punch_clock_templates:id=far', 'punch_clock_templates:location_id=L']);
  });
  it('throws on a read error so the screen keeps its theme', async () => {
    const { client: c } = client({ 'punch_clock_templates:location_id=L': { data: null, error: { message: 'x' } } });
    await expect(fetchPunchClockThemeData(c, 'L')).rejects.toBeTruthy();
  });
});

describe('dateTimeInTimezone', () => {
  it('shows a saved instant as the store wall clock', () => {
    expect(dateTimeInTimezone('2027-01-05T08:00:00Z', 'America/Los_Angeles')).toEqual({ date: '2027-01-05', time: '00:00' });
    expect(dateTimeInTimezone('2027-01-05T08:00:00Z', 'America/New_York')).toEqual({ date: '2027-01-05', time: '03:00' });
  });
});
