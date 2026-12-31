// Overnight support summary (Jordan, 12/28/2026; midnight Pacific, read in the morning): what came in during the last day, what's
// complete and what's still open (oldest first), with system alerts grouped at the bottom.
// Pure: no database or Deno calls, so it is tested from vitest (src/lib/supportSummary.test.ts).

export interface SummaryTicket {
  ticket_number: number;
  status: 'open' | 'in_progress' | 'resolved' | string;
  category: string;
  description: string;
  created_at: string;
  resolved_at: string | null;
  is_system: boolean;
  from_name: string | null;
  /** Latest chat message on the ticket, if any. from_filer = written by the person who filed it. */
  last_message?: { content: string; created_at: string; from_filer: boolean } | null;
}

export const QUIET_DAYS = 3;

/** Why an open ticket needs attention, or null. */
export function attentionFlag(t: SummaryTicket, now: Date): string | null {
  if (t.status === 'resolved') return null;
  const lastAt = new Date(t.last_message?.created_at || t.created_at).getTime();
  const quietDays = Math.floor((now.getTime() - lastAt) / 86_400_000);
  if (!t.last_message || t.last_message.from_filer) return quietDays >= 1 ? `Needs a reply · waiting ${quietDays}d` : 'Needs a reply';
  if (quietDays >= QUIET_DAYS) return `Quiet ${quietDays}d`;
  return null;
}

export interface SummaryColors {
  primary: string;
  text: string;
  container: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  ui_glitch: 'UI Glitch', broken_feature: 'Broken Feature', login_issues: 'Login Issues',
  data_sync_issues: 'Data/Sync Issues', notification_issues: 'Notification Issues',
  scheduling_issues: 'Scheduling Issues', other: 'Other',
};
const STATUS_LABELS: Record<string, string> = { open: 'Open', in_progress: 'In Progress', resolved: 'Resolved' };

export const ticketNo = (n: number) => `#SUP-${String(n).padStart(3, '0')}`;

/** "Hemet — System Alert: …" / "Hemet - System Alert: …" → "Hemet". */
export function alertStore(description: string): string {
  const m = /^(.{1,80}?)\s[—-]\s+System Alert:/.exec(description || '');
  if (m) return m[1].trim();
  return 'Other';
}

const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const short = (s: string, n = 140) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
const daysOpen = (createdAt: string, now: Date) => Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000));

export interface SupportSummary {
  subject: string;
  bodyHtml: string; // inner rows only; caller wraps with the standard header/footer
  counts: { newPeople: number; openPeople: number; needsAttention: number; resolvedToday: number; newAlerts: number; openAlerts: number };
}

/**
 * @param tickets every open ticket, plus every ticket created or resolved in the window
 * @param now     end of the window (window = last 24 hours)
 * @param dateLabel e.g. "Dec 28, 2026", in the reader's time zone
 */
export function buildSupportSummary(tickets: SummaryTicket[], now: Date, dateLabel: string, c: SummaryColors): SupportSummary {
  const since = now.getTime() - 86_400_000;
  const inWindow = (iso: string | null) => !!iso && new Date(iso).getTime() > since && new Date(iso).getTime() <= now.getTime();
  const people = tickets.filter(t => !t.is_system);
  const alerts = tickets.filter(t => t.is_system);

  const newPeople = people.filter(t => inWindow(t.created_at)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const resolvedToday = tickets.filter(t => t.status === 'resolved' && inWindow(t.resolved_at));
  const openPeople = people.filter(t => t.status !== 'resolved')
    .sort((a, b) => (attentionFlag(a, now) ? 0 : 1) - (attentionFlag(b, now) ? 0 : 1) || a.created_at.localeCompare(b.created_at));
  const needsAttention = openPeople.filter(t => attentionFlag(t, now)).length;
  const newAlerts = alerts.filter(t => inWindow(t.created_at));
  const openAlerts = alerts.filter(t => t.status !== 'resolved');

  const label = (txt: string) => `<p style="color:${c.primary};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;margin:24px 0 12px;">${txt}</p>`;
  const box = (inner: string) => `<div style="background:${c.container};border-radius:16px;padding:12px 20px;">${inner}</div>`;
  const flagTag = (txt: string) => `<span style="display:inline-block;background:#fde8e6;color:#b42318;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;margin-left:6px;">${esc(txt)}</span>`;
  const row = (t: SummaryTicket, extra: string, withChat = false) => {
    const flag = withChat ? attentionFlag(t, now) : null;
    const chat = withChat && t.last_message
      ? `<p style="margin:6px 0 0;font-size:12px;line-height:1.5;color:#666;">Latest from ${t.last_message.from_filer ? esc(t.from_name || 'them') : 'support'}: “${esc(short(t.last_message.content, 120))}”</p>`
      : withChat ? `<p style="margin:6px 0 0;font-size:12px;color:#666;">No replies yet.</p>` : '';
    return `
    <div style="padding:10px 0;border-bottom:1px solid #e8e5df;">
      <p style="margin:0;font-size:14px;color:${c.text};"><strong style="color:${c.primary};">${ticketNo(t.ticket_number)}</strong> · ${esc(CATEGORY_LABELS[t.category] || t.category)}${t.from_name ? ` · ${esc(t.from_name)}` : ''}${flag ? flagTag(flag) : ''}<span style="float:right;color:#888;font-size:12px;">${extra}</span></p>
      <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:${c.text};">${esc(short(t.description))}</p>${chat}
    </div>`;
  };
  const none = (txt: string) => `<p style="margin:10px 0;font-size:14px;color:#888;">${txt}</p>`;

  const stat = (n: number, txt: string) => `<td style="text-align:center;padding:8px;"><p style="margin:0;font-size:22px;font-weight:800;color:${c.primary};">${n}</p><p style="margin:2px 0 0;font-size:11px;color:#888;text-transform:uppercase;">${txt}</p></td>`;

  const storeCounts = new Map<string, number>();
  for (const t of newAlerts) storeCounts.set(alertStore(t.description), (storeCounts.get(alertStore(t.description)) || 0) + 1);
  const alertRows = [...storeCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([store, n]) => `<p style="margin:6px 0;font-size:14px;color:${c.text};">${esc(store)}: <strong>${n}</strong></p>`).join('');

  const bodyHtml = `
    <tr><td style="padding:28px 32px;">
      <p style="margin:0 0 8px;font-size:14px;color:#888;">Last 24 hours · ${esc(dateLabel)}</p>
      <table style="width:100%;border-collapse:collapse;background:${c.container};border-radius:16px;"><tr>
        ${stat(newPeople.length, 'New')}${stat(resolvedToday.length, 'Completed')}${stat(openPeople.length, 'Still open')}${stat(newAlerts.length, 'System alerts')}
      </tr></table>
      ${label('New tickets')}
      ${box(newPeople.length ? newPeople.map(t => row(t, esc(STATUS_LABELS[t.status] || t.status))).join('') : none('No new tickets from people.'))}
      ${label('Completed today')}
      ${box(resolvedToday.length ? resolvedToday.map(t => row(t, t.is_system ? 'System' : 'Resolved')).join('') : none('Nothing completed today.'))}
      ${label(needsAttention ? `Still open — ${needsAttention} need${needsAttention === 1 ? 's' : ''} you, flagged first` : 'Still open — oldest first')}
      ${box(openPeople.length ? openPeople.map(t => row(t, `${esc(STATUS_LABELS[t.status] || t.status)} · ${daysOpen(t.created_at, now)}d`, true)).join('') : none('No open tickets from people.'))}
      ${label('System alerts')}
      ${box(`${newAlerts.length ? `<p style="margin:6px 0 8px;font-size:14px;color:${c.text};"><strong>${newAlerts.length}</strong> new in the last 24 hours</p>${alertRows}` : none('No new system alerts.')}<p style="margin:8px 0 4px;font-size:13px;color:#888;">${openAlerts.length} system alert${openAlerts.length === 1 ? '' : 's'} still open in total</p>`)}
    </td></tr>`;

  const subject = `Support summary · ${dateLabel} · ${newPeople.length} new, ${openPeople.length} open${needsAttention ? ` (${needsAttention} need you)` : ''}${newAlerts.length ? `, ${newAlerts.length} alerts` : ''}`;
  return {
    subject,
    bodyHtml,
    counts: { newPeople: newPeople.length, openPeople: openPeople.length, needsAttention, resolvedToday: resolvedToday.length, newAlerts: newAlerts.length, openAlerts: openAlerts.length },
  };
}
