// Punch clock theme: which theme the tablet shows right now (theme wiring fix 2).
//
// A scheduled theme (both start_at and end_at set, is_active) is a TEMPORARY takeover: while now is
// inside its window it wins; outside the window the store's saved default theme
// (location_settings.punch_clock_background_url) shows. Applying a schedule never overwrites that
// default, so when the window ends the default comes back on the next minute tick, no reload.
//
// Display only: nothing here reads or writes punches, PINs, clock rules or breaks.

export const BUILTIN_THEME_KEYS = ['nature_facts', 'historical_quotes'] as const;

export interface ThemeTemplateRow {
  id: string;
  background_url: string | null;
  overlay_text: string | null;
  text_color: string | null;
  background_urls: unknown;
  overlay_texts: unknown;
  text_shadow: boolean | null;
  text_position: string | null;
  slide_duration: number | null;
  start_at: string | null;
  end_at: string | null;
  is_active: boolean | null;
  updated_at?: string | null;
}

export interface ThemeSettingsRow {
  punch_clock_background_url: string | null;
  punch_clock_overlay_text: string | null;
  punch_clock_text_color: string | null;
  punch_clock_text_shadow: boolean | null;
  birthday_events_enabled: boolean | null;
}

export interface PunchClockThemeData {
  settings: ThemeSettingsRow | null;
  /** Every theme row at this store. */
  templates: ThemeTemplateRow[];
  /** The saved default theme row when it is not in templates (old rows saved by id from elsewhere). */
  defaultTemplate: ThemeTemplateRow | null;
}

export interface ResolvedPunchClockTheme {
  source: 'scheduled' | 'default' | 'builtin';
  themeId: string | null;
  /** 'custom_multi' for slide themes, a built-in key, an image URL, or null (= nature). */
  background: string | null;
  backgroundUrls: string[];
  overlayText: string | null;
  overlayTexts: string[];
  textColor: string;
  textShadow: boolean;
  textPosition: 'overlay' | 'below';
  slideDuration: number;
  /** When the scheduled takeover ends (ISO), else null. */
  activeUntil: string | null;
}

const asStrings = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : []);
const ts = (v: string | null | undefined): number => (v ? Date.parse(v) : NaN);

/** The scheduled takeover active at nowMs, or null. Both ends must be set and now inside [start, end]. */
export function activeScheduledTemplate(templates: ThemeTemplateRow[], nowMs: number): ThemeTemplateRow | null {
  const live = templates.filter((t) => {
    if (t.is_active === false || t.is_active == null) return false;
    const s = ts(t.start_at);
    const e = ts(t.end_at);
    return Number.isFinite(s) && Number.isFinite(e) && s <= nowMs && nowMs <= e;
  });
  live.sort((a, b) => ts(b.start_at) - ts(a.start_at) || (ts(b.updated_at) || 0) - (ts(a.updated_at) || 0));
  return live[0] ?? null;
}

function fromTemplate(t: ThemeTemplateRow, source: 'scheduled' | 'default'): ResolvedPunchClockTheme {
  const urls = asStrings(t.background_urls);
  const multi = urls.length > 0;
  return {
    source,
    themeId: t.id,
    background: multi ? 'custom_multi' : t.background_url,
    backgroundUrls: multi ? urls : [],
    overlayText: multi ? null : t.overlay_text,
    overlayTexts: multi ? asStrings(t.overlay_texts) : [],
    textColor: t.text_color || '#FFFFFF',
    textShadow: t.text_shadow ?? false,
    textPosition: t.text_position === 'below' ? 'below' : 'overlay',
    slideDuration: t.slide_duration ?? 10,
    activeUntil: source === 'scheduled' ? t.end_at : null,
  };
}

function builtin(background: string | null, s: ThemeSettingsRow | null): ResolvedPunchClockTheme {
  return {
    source: 'builtin',
    themeId: background,
    background,
    backgroundUrls: [],
    overlayText: s?.punch_clock_overlay_text ?? null,
    overlayTexts: [],
    textColor: s?.punch_clock_text_color || '#FFFFFF',
    textShadow: s?.punch_clock_text_shadow ?? false,
    textPosition: 'overlay',
    slideDuration: 10,
    activeUntil: null,
  };
}

/** The theme to show at nowMs: scheduled takeover, else the saved default, else a built-in. */
export function resolvePunchClockTheme(data: PunchClockThemeData, nowMs: number): ResolvedPunchClockTheme {
  const scheduled = activeScheduledTemplate(data.templates, nowMs);
  if (scheduled) return fromTemplate(scheduled, 'scheduled');

  const savedId = data.settings?.punch_clock_background_url ?? null;
  if (savedId && !(BUILTIN_THEME_KEYS as readonly string[]).includes(savedId)) {
    const t = data.templates.find((x) => x.id === savedId) ?? (data.defaultTemplate?.id === savedId ? data.defaultTemplate : null);
    // Saved theme deleted / unreadable -> nature (same as before).
    return t ? fromTemplate(t, 'default') : builtin('nature_facts', null);
  }
  return builtin(savedId, data.settings);
}

/** Stable key so the screen only re-applies when what it shows actually changed. */
export function themeSignature(r: ResolvedPunchClockTheme): string {
  return JSON.stringify(r);
}

const SETTINGS_COLS = 'punch_clock_background_url, punch_clock_overlay_text, punch_clock_text_color, punch_clock_text_shadow, birthday_events_enabled';
const TEMPLATE_COLS = 'id, background_url, overlay_text, text_color, background_urls, overlay_texts, text_shadow, text_position, slide_duration, start_at, end_at, is_active, updated_at';

/** One read of everything the tablet needs to pick its theme. Throws on a read error (caller keeps what it shows). */
export async function fetchPunchClockThemeData(client: { from: (t: string) => any }, locationId: string): Promise<PunchClockThemeData> {
  const [settingsRes, templatesRes] = await Promise.all([
    client.from('location_settings').select(SETTINGS_COLS).eq('location_id', locationId).maybeSingle(),
    client.from('punch_clock_templates').select(TEMPLATE_COLS).eq('location_id', locationId),
  ]);
  if (settingsRes.error) throw settingsRes.error;
  if (templatesRes.error) throw templatesRes.error;
  const settings = (settingsRes.data as ThemeSettingsRow | null) ?? null;
  const templates = ((templatesRes.data as ThemeTemplateRow[]) || []);

  let defaultTemplate: ThemeTemplateRow | null = null;
  const savedId = settings?.punch_clock_background_url;
  if (savedId && !(BUILTIN_THEME_KEYS as readonly string[]).includes(savedId) && !templates.some((t) => t.id === savedId)) {
    const { data } = await client.from('punch_clock_templates').select(TEMPLATE_COLS).eq('id', savedId).maybeSingle();
    defaultTemplate = (data as ThemeTemplateRow | null) ?? null;
  }
  return { settings, templates, defaultTemplate };
}

/** ISO instant -> { date: 'yyyy-MM-dd', time: 'HH:mm' } as the store's wall clock. */
export function dateTimeInTimezone(iso: string, timezone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
