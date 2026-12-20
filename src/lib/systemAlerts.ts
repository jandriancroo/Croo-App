import type { Database } from '@/integrations/supabase/types';

export type SystemAlert = Database['public']['Tables']['system_alerts']['Row'];
export const ALERT_THEMES = [
  { value: 'default', label: 'Default' }, { value: 'oled', label: 'Dark Mode' },
  { value: 'earth', label: 'Warm Earth' }, { value: 'beach', label: 'Beach' },
  { value: 'cupcake', label: 'Cupcake' }, { value: 'spookified', label: 'Spookified' },
];

export function safeAlertLink(value: string): boolean {
  if (value.includes('\\') || !(/^(https:\/\/|\/)/.test(value))) return false;
  if (/^\/[^/\\]/.test(value) && !value.includes('\\')) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

export function systemAlertIsDeliverable(status: string): boolean {
  return status === 'published';
}

export function validateSystemAlert(alert: Pick<SystemAlert, 'title' | 'body' | 'action_kind' | 'action_value' | 'action_label' | 'video_url'>): string | null {
  if (!alert.title.trim() || alert.title.trim().length > 160) return 'Enter a title (up to 160 characters).';
  if (alert.body.length > 4000) return 'Keep the message under 4,000 characters.';
  if (!alert.action_label.trim()) return 'Enter a button label.';
  if (alert.action_kind === 'theme' && !ALERT_THEMES.some(t => t.value === alert.action_value)) return 'Choose a theme.';
  if (alert.action_kind === 'link' && !safeAlertLink(alert.action_value || '')) return 'Use an app path or a secure https link.';
  if (alert.video_url && !/^https:\/\//.test(alert.video_url)) return 'Use a secure https video link.';
  return null;
}

export function videoEmbedUrl(value: string): string | null {
  try {
    const url = new URL(value);
    let id: string | null = null;
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) id = url.searchParams.get('v') || url.pathname.split('/').filter(Boolean)[1];
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    if (['vimeo.com', 'www.vimeo.com'].includes(url.hostname) && /^\/\d+$/.test(url.pathname)) return `https://player.vimeo.com/video${url.pathname}`;
  } catch { return null; }
  return null;
}
export type AlertBodyBlock = { kind: 'p' | 'ul' | 'ol'; lines: string[] };
/** Lines starting with "- " or "• " become bullets; "1. " style lines become a numbered list. */
export function alertBodyBlocks(body: string): AlertBodyBlock[] {
  const blocks: AlertBodyBlock[] = [];
  for (const raw of body.split('\n')) {
    const ul = raw.match(/^\s*[-•*]\s+(.*)$/); const ol = raw.match(/^\s*\d+[.)]\s+(.*)$/);
    const kind = ul ? 'ul' : ol ? 'ol' : 'p';
    const text = ul ? ul[1] : ol ? ol[1] : raw;
    const last = blocks[blocks.length - 1];
    if (kind === 'p' && !raw.trim()) { if (last?.kind === 'p') blocks.push({ kind: 'p', lines: [] }); continue; }
    if (last && last.kind === kind) last.lines.push(text); else blocks.push({ kind, lines: [text] });
  }
  return blocks.filter(b => b.lines.length);
}

export const ALERT_BUTTON_PRESETS = ['Got it', 'Try it now', 'Watch the video', 'Learn more', 'Take me there'];

// ---- Location scoping (0168) ----
// system_alerts.location_ids: NULL = all locations; otherwise only people assigned (user_locations)
// to at least one listed store see the alert. The database enforces the same rule.

export interface AlertLocationOption {
  id: string;
  name: string;
  organizationName?: string | null;
}

/** Saved scope for an alert, tolerant of rows read before 0168 (column missing => undefined => all). */
export function alertLocationIds(alert: { location_ids?: string[] | null } | null | undefined): string[] | null {
  const ids = alert?.location_ids;
  return Array.isArray(ids) && ids.length > 0 ? ids : null;
}

/**
 * What gets written to location_ids. "Only me (test)" alerts and "All locations" save NULL;
 * otherwise the picked ids, de-duplicated, in the order the picker lists the stores.
 */
export function alertLocationIdsForSave(
  audience: string,
  scope: 'all' | 'specific',
  selected: string[],
  options: AlertLocationOption[],
): string[] | null {
  if (audience !== 'all' || scope === 'all') return null;
  const wanted = new Set(selected);
  const ordered = options.filter(o => wanted.has(o.id)).map(o => o.id);
  const extra = [...wanted].filter(id => !options.some(o => o.id === id));
  const ids = [...ordered, ...extra];
  return ids.length ? ids : [];
}

/** Save-time check for the location picker. */
export function validateSystemAlertLocations(audience: string, scope: 'all' | 'specific', selected: string[]): string | null {
  if (audience === 'all' && scope === 'specific' && selected.length === 0) return 'Pick at least one location, or choose All locations.';
  return null;
}

/** Card label: "All locations", store names (up to 3), or "N locations". */
export function alertLocationScopeLabel(
  alert: { audience: string; location_ids?: string[] | null },
  options: AlertLocationOption[] = [],
): string {
  if (alert.audience !== 'all') return 'Only me (test)';
  const ids = alertLocationIds(alert);
  if (!ids) return 'Everyone · All locations';
  const names = ids.map(id => options.find(o => o.id === id)?.name).filter((n): n is string => !!n);
  if (names.length === ids.length && ids.length <= 3) return `Everyone · ${names.join(', ')}`;
  return `Everyone · ${ids.length} location${ids.length === 1 ? '' : 's'}`;
}

/** Ship-confirm sentence for who will see the alert. */
export function alertDeliveryDescription(
  alert: { audience: string; location_ids?: string[] | null },
  options: AlertLocationOption[] = [],
): string {
  if (alert.audience !== 'all') return 'Only you will see this test alert on Dash.';
  const ids = alertLocationIds(alert);
  if (!ids) return 'Everyone will see this once when they next open Dash.';
  const label = alertLocationScopeLabel(alert, options).replace(/^Everyone · /, '');
  return `Everyone assigned to ${label} will see this once when they next open Dash.`;
}

/** PostgREST / Postgres errors meaning 0168 (location_ids) isn't applied yet. */
export function isMissingLocationScopeColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (error.code === 'PGRST204' || error.code === '42703') && /location_ids/.test(error.message ?? '');
}
