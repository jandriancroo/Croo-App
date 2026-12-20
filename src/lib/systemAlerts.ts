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

// ---- Role scoping + scheduled publish (0170) ----
// system_alerts.min_role: NULL = everyone; 'manager' = Managers & up; 'admin' = Admins & Owners.
// The database checks it with public.has_role_or_higher (the app's role hierarchy).
// system_alerts.scheduled_for: NULL = live on ship; a future time on a published alert = scheduled (hidden until then).

export type AlertMinRole = 'manager' | 'admin';
export type AlertRoleScope = 'everyone' | AlertMinRole;

export const ALERT_ROLE_SCOPES: { value: AlertRoleScope; label: string }[] = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'manager', label: 'Managers & up' },
  { value: 'admin', label: 'Admins & Owners' },
];

const ROLE_RANK: Record<AlertRoleScope, number> = { everyone: 0, manager: 1, admin: 2 };

/** Saved role scope, tolerant of rows read before 0170 (column missing => undefined => everyone). */
export function alertMinRole(alert: { min_role?: string | null } | null | undefined): AlertMinRole | null {
  return alert?.min_role === 'manager' || alert?.min_role === 'admin' ? alert.min_role : null;
}

export function alertRoleScope(alert: { audience: string; min_role?: string | null }): AlertRoleScope {
  return alert.audience === 'all' ? (alertMinRole(alert) ?? 'everyone') : 'everyone';
}

/** What gets written to min_role. "Only me (test)" and Everyone save NULL. */
export function alertMinRoleForSave(audience: string, scope: AlertRoleScope): AlertMinRole | null {
  if (audience !== 'all' || scope === 'everyone') return null;
  return scope;
}

export function alertRoleScopeLabel(scope: AlertRoleScope): string {
  return ALERT_ROLE_SCOPES.find(s => s.value === scope)?.label ?? 'Everyone';
}

export function alertScheduledFor(alert: { scheduled_for?: string | null } | null | undefined): string | null {
  return alert?.scheduled_for || null;
}

/** Published with a schedule still in the future: shipped, but nobody except super admins can see it yet. */
export function isAlertScheduled(
  alert: { status: string; scheduled_for?: string | null },
  now: Date = new Date(),
): boolean {
  const at = alertScheduledFor(alert);
  return alert.status === 'published' && !!at && new Date(at).getTime() > now.getTime();
}

/** Card badge text: draft / scheduled / published / retired. */
export function alertDisplayStatus(
  alert: { status: string; scheduled_for?: string | null },
  now: Date = new Date(),
): 'draft' | 'scheduled' | 'published' | 'retired' {
  if (isAlertScheduled(alert, now)) return 'scheduled';
  return alert.status === 'draft' || alert.status === 'retired' ? alert.status : 'published';
}

/** "Mon, Dec 21, 8:00 AM" in the viewer's local time. */
export function formatAlertSchedule(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** ISO -> value for <input type="datetime-local"> in local time ("YYYY-MM-DDTHH:mm"). */
export function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** datetime-local value (local time) -> UTC ISO string, or null when empty/invalid. */
export function fromDateTimeLocalValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Save-time check: a schedule must be in the future (unless it is the unchanged saved value). */
export function validateSystemAlertSchedule(
  scheduledFor: string | null,
  previous: string | null = null,
  now: Date = new Date(),
): string | null {
  if (!scheduledFor) return null;
  if (previous && new Date(previous).getTime() === new Date(scheduledFor).getTime()) return null;
  if (new Date(scheduledFor).getTime() <= now.getTime()) return 'Pick a schedule time in the future, or clear the schedule to ship right away.';
  return null;
}

/** Card label: "Everyone · All locations", "Managers & up · Georgetown, Hemet", "Only me (test)". */
export function alertAudienceScopeLabel(
  alert: { audience: string; location_ids?: string[] | null; min_role?: string | null },
  options: AlertLocationOption[] = [],
): string {
  const base = alertLocationScopeLabel(alert, options);
  const role = alertMinRole(alert);
  if (alert.audience !== 'all' || !role) return base;
  return base.replace(/^Everyone/, alertRoleScopeLabel(role));
}

/** Ship-confirm sentence: who sees it and when. */
export function alertShipDescription(
  alert: { audience: string; location_ids?: string[] | null; min_role?: string | null; scheduled_for?: string | null },
  options: AlertLocationOption[] = [],
  now: Date = new Date(),
): string {
  if (alert.audience !== 'all') return 'Only you will see this test alert on Dash, immediately.';
  const role = alertMinRole(alert);
  const who = role ? alertRoleScopeLabel(role) : 'Everyone';
  const ids = alertLocationIds(alert);
  const where = ids ? ` assigned to ${alertLocationScopeLabel(alert, options).replace(/^Everyone · /, '')}` : '';
  const at = alertScheduledFor(alert);
  const when = at && new Date(at).getTime() > now.getTime()
    ? `starting ${formatAlertSchedule(at)} (it stays hidden until then; you can reschedule, move it back to draft, or cancel it before that)`
    : 'the next time they open Dash';
  return `${who}${where} will see this once, ${when}.`;
}

/** PostgREST / Postgres errors meaning 0170 (min_role / scheduled_for) isn't applied yet. */
export function isMissingScheduleRoleColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (error.code === 'PGRST204' || error.code === '42703') && /min_role|scheduled_for/.test(error.message ?? '');
}

// ---- In-app page picker for "Open page or link" buttons ----
// Every path below is a real route in src/App.tsx; the access tier follows that page's own role check / nav entry.

export type AlertPageTier = 'all' | 'shift_manager' | 'manager' | 'admin' | 'org_admin';

export interface AlertPageOption {
  path: string;
  label: string;
  tier: AlertPageTier;
}

export const ALERT_PAGE_GROUPS: { tier: AlertPageTier; label: string; pages: AlertPageOption[] }[] = [
  { tier: 'all', label: 'All employees', pages: [
    { path: '/dashboard', label: 'Dashboard', tier: 'all' },
    { path: '/my-profile', label: 'My Profile', tier: 'all' },
    { path: '/schedule', label: 'Schedule', tier: 'all' },
    { path: '/availability', label: 'Availability', tier: 'all' },
    { path: '/tasks', label: 'Tasks', tier: 'all' },
    { path: '/messages', label: 'Messages', tier: 'all' },
    { path: '/my-team', label: 'My Team', tier: 'all' },
    { path: '/my-alerts', label: 'My Alerts', tier: 'all' },
    { path: '/knowledge-base', label: 'Knowledge Base', tier: 'all' },
    { path: '/certifications', label: 'Certifications', tier: 'all' },
    { path: '/settings', label: 'Settings', tier: 'all' },
  ] },
  { tier: 'shift_manager', label: 'Shift managers & up', pages: [
    { path: '/logbook', label: 'LogBook', tier: 'shift_manager' },
  ] },
  { tier: 'manager', label: 'Managers & up', pages: [
    { path: '/time-tracking', label: 'Time Tracking', tier: 'manager' },
    { path: '/schedule-settings', label: 'Schedule Settings', tier: 'manager' },
  ] },
  { tier: 'admin', label: 'Admins & up', pages: [
    { path: '/users', label: 'User Management', tier: 'admin' },
  ] },
  { tier: 'org_admin', label: 'Org admins & owners', pages: [
    { path: '/reporting', label: 'Reporting', tier: 'org_admin' },
    { path: '/billing', label: 'Billing', tier: 'org_admin' },
  ] },
];

export const ALERT_PAGES: AlertPageOption[] = ALERT_PAGE_GROUPS.flatMap(g => g.pages);

export const CUSTOM_PAGE_VALUE = '__custom__';

/** Finds a listed page for a saved action_value (ignores a trailing slash, query or hash). */
export function findAlertPage(value: string | null | undefined): AlertPageOption | null {
  if (!value) return null;
  const path = value.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return ALERT_PAGES.find(p => p.path === path) ?? null;
}

/** Minimum alert role scope so everyone who receives the alert can open the page. */
export function requiredRoleScopeForPage(page: AlertPageOption | null): AlertRoleScope {
  if (!page || page.tier === 'all') return 'everyone';
  if (page.tier === 'admin' || page.tier === 'org_admin') return 'admin';
  return 'manager'; // shift_manager and manager pages: Managers & up is the narrowest tier that fits cleanly
}

export interface AlertPageAccessMismatch {
  page: AlertPageOption;
  required: AlertRoleScope;
  message: string;
  fixable: boolean;
}

/**
 * Warns when the linked page needs a higher role than the alert's audience.
 * "Only me (test)" never warns. LogBook (shift managers & up) warns for Everyone, because team members can't open it.
 */
export function alertPageAccessMismatch(
  alert: { audience: string; min_role?: string | null; action_kind: string; action_value: string | null },
): AlertPageAccessMismatch | null {
  if (alert.action_kind !== 'link' || alert.audience !== 'all') return null;
  const page = findAlertPage(alert.action_value);
  if (!page) return null;
  const scope = alertRoleScope(alert);
  if (page.tier === 'all') return null;
  const required = requiredRoleScopeForPage(page);
  if (page.tier === 'shift_manager') {
    if (scope !== 'everyone') return null;
    return { page, required, fixable: true, message: `${page.label} is only for shift managers and up. Team members who get this alert won't be able to open it.` };
  }
  if (ROLE_RANK[scope] >= ROLE_RANK[required]) return null;
  const tierLabel = ALERT_PAGE_GROUPS.find(g => g.tier === page.tier)?.label ?? alertRoleScopeLabel(required);
  return { page, required, fixable: true, message: `${page.label} is only for ${tierLabel.toLowerCase()}. People below that who get this alert won't be able to open it.` };
}
