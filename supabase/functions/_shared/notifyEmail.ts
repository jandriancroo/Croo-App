import { escapeEmailHtml, escapeEmailTextWithBreaks, renderEmailDateLine, renderEmailFooter, renderEmailHeader, resolveEmailLogo, wrapEmail } from './emailHeader.ts';
import { defaultEmailEnabled, emailSettingsKey, EMAIL_FALLBACK_KEYS } from './notificationDefaults.ts';
import { DateTime } from 'https://esm.sh/luxon@3.7.2';
import { equipmentAlertCopy } from './equipmentCheck.ts';

export const EMAIL_ALWAYS_KEYS = new Set(['late_arrival_self', 'no_call_no_show_self', 'cert_expiring_self', 'read_and_sign']);

/** Manager clock-in alerts that share the late-arrivals email setting. */
export const MANAGER_CLOCK_ALERT_TYPES = new Set(['late_arrivals', 'late_arrival', 'no_call_no_show', 'toast_late_clock_in']);

export function formatShiftStartLabel(startTime: unknown): string {
  const raw = String(startTime ?? '').slice(0, 5);
  const dt = DateTime.fromFormat(raw, 'HH:mm');
  return dt.isValid ? dt.toFormat('h:mm a') : '';
}

/** Store + employee copy for manager late / no-call/no-show emails. Lookups are done by the caller. */
export function managerClockAlertCopy(opts: {
  notificationType: string;
  locationName: string;
  employeeName: string;
  startTimeLabel?: string | null;
}): { kind: string; subject: string; paragraph: string } | null {
  const employeeName = String(opts.employeeName ?? '').replace(/\s+/g, ' ').trim();
  const locationName = String(opts.locationName ?? '').replace(/\s+/g, ' ').trim();
  if (!employeeName || !locationName) return null;
  const isNcns = opts.notificationType === 'no_call_no_show';
  const kind = isNcns ? 'No-call/no-show' : 'Late arrival';
  const start = String(opts.startTimeLabel ?? '').trim();
  const scheduled = start ? ` was scheduled at ${start} at ${locationName}` : ` was scheduled at ${locationName}`;
  const verb = isNcns ? "hasn't clocked in" : 'has not clocked in';
  return {
    kind,
    subject: `${kind}: ${locationName} · ${employeeName}`,
    paragraph: `${employeeName}${scheduled} and ${verb}.`,
  };
}

export type PushOutcome = { attempted: number; succeeded: number; dead: number };
export interface NotifyEmailInput {
  notification_type: string;
  eligible_user_ids: string[];
  location_id?: string;
  data: Record<string, any>;
  tokenUsers: Set<string>;
  pushResults: Map<string, PushOutcome>;
  fromHomeAllowed: Set<string>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const LABELS: Record<string, string> = {
  announcements: 'Announcements', schedule_updates: 'Schedule updates', shift_reminders: 'Shift reminders',
  shift_approvals: 'Shift approvals', late_arrivals: 'Late arrivals', certification_expiring: 'Certification alerts',
  employee_write_up: 'Employee write-up', read_and_sign: 'Read and sign', training_approval: 'Training approval',
  chat_messages: 'Chat messages', hourly_sales_pulse: 'Hourly sales pulse', day_part_pulse: 'Day part pulse',
  shift_overstay: 'Shift overstay', cash_drawer_count: 'Drawer counts', cash_safe_count: 'Safe counts',
  cash_bank_deposit: 'Bank deposits', logbook_entry: 'Logbook entry', catering_order: 'Catering order',
  task_assigned: 'Task assigned', quick_task: 'Quick task', alarm_task: 'Task reminder',
  late_arrival_self: 'Your late arrival', no_call_no_show_self: 'Please contact your manager',
  cert_expiring_self: 'Your certification',
  equipment_check: 'Equipment check',
};

// Record values are used only after scope verification; no request title/body/html reaches this module.
async function template(client: any, i: NotifyEmailInput, key: string) {
  const d = i.data;
  const load = async (table: string, id: string) => {
    if (!UUID.test(id)) return null;
    const r = await client.from(table).select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data || (r.data.location_id && r.data.location_id !== i.location_id)) return null;
    return r.data;
  };
  let ref: string | undefined;
  let paragraph = `There is a new ${LABELS[key]?.toLowerCase() ?? 'notification'} for you.`;
  let path = '/dashboard';
  let chat: string | null = null;
  let owner: string | null = null;
  let subject: string | undefined;
  let headerTitle: string | undefined;
  let announcement: { subject: string; body: string; posted: string } | null = null;
  const postId = d.post_id ?? d.postId;
  const chatId = d.chat_id ?? d.chatId;
  if (EMAIL_ALWAYS_KEYS.has(i.notification_type)) {
    const loc = await load('locations', i.location_id ?? '');
    const settings = await client.from('location_settings').select('timezone').eq('location_id', i.location_id).maybeSingle();
    if (!loc || settings.error) return null;
    const zone = settings.data?.timezone ?? 'America/Los_Angeles';
    if (i.notification_type === 'read_and_sign') {
      const assignment = await load('read_and_sign_assignments', d.assignment_id);
      const doc = assignment && await load('read_and_sign_documents', assignment.document_id);
      if (!assignment || !doc || !doc.is_active || assignment.signed_at || doc.location_id !== i.location_id) return null;
      owner = assignment.employee_id;
      ref = assignment.id;
      paragraph = `New document to read & sign: ${doc.title}.`;
    } else if (i.notification_type === 'cert_expiring_self') {
      const cert = await load('certifications', d.cert_id);
      if (!cert) return null;
      owner = cert.user_id;
      ref = cert.id;
      const expiry = DateTime.fromFormat(String(cert.expiration_date), 'yyyy-MM-dd', { zone });
      if (!expiry.isValid) return null;
      const days = Math.round(expiry.diff(DateTime.now().setZone(zone).startOf('day'), 'days').days);
      paragraph = `Your ${cert.certification_type} expires ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}. Upload your new card in CrooHQ so you stay on the schedule.`;
      path = '/certifications';
    } else if (d.toast_shift_id) {
      const result = await client.from('toast_shifts').select('*').eq('toast_shift_id', d.toast_shift_id).eq('location_id', i.location_id).maybeSingle();
      const shift = result.error ? null : result.data;
      if (!shift || shift.location_id !== i.location_id || !shift.in_time) return null;
      owner = shift.croo_user_id;
      ref = shift.id;
      const scheduleResult = shift.croo_scheduled_shift_id ? await load('scheduled_shifts', shift.croo_scheduled_shift_id) : null;
      const actualIn = DateTime.fromISO(String(shift.in_time), { zone });
      const scheduledIn = scheduleResult ? DateTime.fromFormat(`${shift.shift_date} ${String(scheduleResult.start_time).slice(0, 5)}`, 'yyyy-MM-dd HH:mm', { zone }) : null;
      const late = actualIn.isValid && scheduledIn?.isValid ? Math.max(0, Math.floor(actualIn.diff(scheduledIn, 'minutes').minutes)) : null;
      paragraph = `You clocked in ${late === null ? '' : `${late} min `}late at ${loc.name} today (from Toast).`;
      path = '/schedule';
    } else {
      const shift = await load('scheduled_shifts', d.shift_id);
      const schedule = shift && await load('schedules', shift.schedule_id);
      if (!shift || !schedule || schedule.location_id !== i.location_id) return null;
      owner = shift.user_id;
      ref = shift.id;
      const start = DateTime.fromFormat(String(shift.start_time).slice(0, 5), 'HH:mm', { zone }).toFormat('h:mm a');
      paragraph = i.notification_type === 'no_call_no_show_self'
        ? `You were scheduled at ${start} at ${loc.name} and haven't clocked in. Please contact your manager now.`
        : `You were scheduled at ${start} at ${loc.name}. You haven't clocked in yet. If you're running late, let your manager know.`;
      path = '/schedule';
    }
    if (!owner || !i.eligible_user_ids.includes(owner)) return null;
  } else if (i.notification_type === 'equipment_check') {
    // Same unit failed its temp check on 2 separate days. Copy comes from the
    // stored alert row (store-scoped by load), never from the request.
    const alert = await load('equipment_check_alerts', String(d.equipment_alert_id ?? ''));
    if (!alert) return null;
    const store = await load('locations', i.location_id ?? '');
    const copy = equipmentAlertCopy({ ...alert, location_name: store?.name ?? alert.location_name });
    ref = `equipment_check:${alert.id}`;
    paragraph = copy.paragraph;
    subject = copy.subject;
    headerTitle = copy.title;
    path = '/dashboard';
  } else if (postId) {
    const post = await load('announcement_posts', postId);
    if (!post || post.deleted_at) return null;
    paragraph = post.subject ? `New announcement: ${post.subject}` : 'A new team announcement is ready.';
    // Full announcement goes in the email (Jordan, Dec 26, 2026). Stored row only, escaped at render.
    announcement = { subject: String(post.subject ?? ''), body: String(post.body ?? ''), posted: String(post.created_at ?? '') };
    ref = `${post.id}:${post.updated_at ?? post.created_at}`;
    path = `/messages?post=${encodeURIComponent(post.id)}`;
  } else if (chatId) {
    const record = await load('chats', chatId);
    if (!record) return null;
    if (key === 'announcements' && !record.is_announcement) return null;
    chat = record.id;
    paragraph = `New messages in ${record.title || 'your chat'}.`;
    ref = `${record.id}:${record.updated_at ?? record.created_at}`;
    // Latest persisted message gives an event reference, never caller preview.
    const msg = await client.from('messages').select('id,created_at').eq('chat_id', record.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (msg.error) return null;
    if (msg.data) ref = msg.data.id;
    path = `/messages?chat=${encodeURIComponent(record.id)}`;
  } else if (d.schedule_id || d.shift_id || d.offer_id) {
    const table = d.offer_id ? 'shift_offers' : d.shift_id ? 'scheduled_shifts' : 'schedules';
    let record = await load(table, d.offer_id ?? d.shift_id ?? d.schedule_id);
    if (!record) return null;
    if (!record.location_id && record.schedule_id) {
      const schedule = await load('schedules', record.schedule_id);
      if (!schedule) return null;
      record = { ...record, location_id: schedule.location_id };
    }
    if (record.location_id !== i.location_id) return null;
    ref = `${record.id}:${record.updated_at ?? record.published_at ?? record.created_at}`;
    paragraph = key === 'shift_approvals' ? 'Your shift offer or approval has an update.' : key === 'late_arrivals' ? 'A scheduled shift needs attention.' : 'Your schedule has an update. Check your shifts.';
    path = '/schedule';
    // Shift offers open Messages, same as the shift-offer push (url '/messages').
    if (d.offer_id && key === 'shift_approvals') path = '/messages';
    if (MANAGER_CLOCK_ALERT_TYPES.has(i.notification_type) && record.user_id) {
      const employee = await load('profiles', record.user_id);
      const store = await load('locations', i.location_id ?? '');
      const copy = managerClockAlertCopy({
        notificationType: i.notification_type,
        locationName: store?.name ?? '',
        employeeName: employee?.full_name ?? '',
        startTimeLabel: formatShiftStartLabel(record.start_time),
      });
      if (copy) {
        paragraph = copy.paragraph;
        subject = copy.subject;
        headerTitle = copy.kind;
      }
    }
  } else if (d.task_id || d.cert_id || d.certification_id) {
    const cert = d.cert_id ?? d.certification_id;
    const record = await load(cert ? 'certifications' : 'temporary_tasks', cert ?? d.task_id);
    if (!record) return null;
    if (cert && !i.eligible_user_ids.includes(record.user_id)) return null;
    ref = `${record.id}:${record.updated_at ?? record.created_at}`;
    paragraph = cert ? 'Your certification needs attention. Check its expiration date.' : `A task is ready: ${record.title || 'Assigned task'}.`;
    path = cert ? `/certifications?cert=${encodeURIComponent(record.id)}` : '/dashboard';
  } else if (d.ticket_id) {
    const ticket = await load('support_tickets', d.ticket_id);
    if (!ticket) return null;
    ref = `${ticket.id}:${ticket.updated_at ?? ticket.created_at}`;
    paragraph = 'There is a new response from CrooHQ support.';
    path = `/settings?support_ticket=${encodeURIComponent(ticket.id)}`;
  } else if (['logbook_entry', 'cash_drawer_count', 'cash_safe_count', 'cash_bank_deposit', 'catering_order'].includes(key)) {
    let q = client.from(key === 'catering_order' ? 'catering_orders' : 'logbook_entries').select('id,updated_at,created_at').eq('location_id', i.location_id);
    if (d.entry_id || d.order_id) q = q.eq('id', d.entry_id ?? d.order_id);
    const r = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (r.error || !r.data) return null;
    ref = `${r.data.id}:${r.data.updated_at ?? r.data.created_at}`;
  }
  // Service-origin stable alert ref permits fixed generic text without private row values.
  if (typeof d.dedup_ref === 'string' && d.dedup_ref.length <= 500) ref = d.dedup_ref;
  if (!ref || !LABELS[key]) return null;
  if (key === 'hourly_sales_pulse' || key === 'day_part_pulse') ref = `${i.location_id}:${ref}`;
  return { ref, paragraph, path, chat, owner, subject, headerTitle, announcement };
}

export async function notifyEmail(client: any, i: NotifyEmailInput): Promise<{ emailed: number; emailed_fallback: number }> {
  const counts = { emailed: 0, emailed_fallback: 0 };
  if (Deno.env.get('NOTIFY_EMAIL_ENABLED') === 'false') return counts;
  const key = emailSettingsKey(i.notification_type);
  const always = EMAIL_ALWAYS_KEYS.has(i.notification_type);
  if (i.notification_type === 'schedule_published' || !i.location_id || key === 'overdue_checklists' || key === 'test' || i.data.type === 'hiring_message') return counts;
  const content = await template(client, i, key);
  if (!content) return counts;
  const settings = await client.from('user_notification_settings').select('user_id,email_enabled').eq('notification_type', key).eq('location_id', i.location_id).in('user_id', i.eligible_user_ids);
  const profiles = await client.from('profiles').select('id,email,is_active').in('id', i.eligible_user_ids);
  const bounced = await client.from('bounced_emails').select('email_address');
  const suppressed = await client.from('suppressed_emails').select('email');
  if (settings.error || profiles.error || bounced.error || suppressed.error) return counts;
  const blocked = new Set<string>([...(bounced.data ?? []).map((r: any) => String(r.email_address).toLowerCase()), ...(suppressed.data ?? []).map((r: any) => String(r.email).toLowerCase())]);
  const loc = await client.from('locations').select('name').eq('id', i.location_id).maybeSingle();
  if (loc.error || !loc.data) return counts;
  const logo = await resolveEmailLogo(client, { locationId: i.location_id });
  for (const p of profiles.data ?? []) {
    if (content.owner && p.id !== content.owner) continue;
    const email = String(p.email ?? '').trim().toLowerCase();
    if (p.is_active !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /@example\.com$/i.test(email) || blocked.has(email)) continue;
    const outcome = i.pushResults.get(p.id);
    const fallback = EMAIL_FALLBACK_KEYS.has(key) && (!i.tokenUsers.has(p.id) || !!(outcome && outcome.attempted > 0 && outcome.dead === outcome.attempted && outcome.succeeded === 0));
    const enabled = (settings.data ?? []).find((s: any) => s.user_id === p.id)?.email_enabled ?? defaultEmailEnabled(key);
    if (!always && !fallback && (!enabled || !i.fromHomeAllowed.has(p.id))) continue;
    const e = escapeEmailHtml;
    const label = LABELS[key];
    const headerTitle = content.headerTitle ?? label;
    const mailSubject = content.subject ?? `${label} — ${loc.data.name}`;
    let postedLabel = '';
    if (content.announcement?.posted) {
      const tzRow = await client.from('location_settings').select('timezone').eq('location_id', i.location_id).maybeSingle();
      const postedAt = DateTime.fromISO(String(content.announcement.posted), { zone: tzRow.data?.timezone ?? 'America/Los_Angeles' });
      if (postedAt.isValid) postedLabel = postedAt.toFormat('cccc, LLLL d, yyyy');
    }
    const bodyHtml = content.announcement
      ? `${content.announcement.subject ? `<h2 style="margin:0 0 16px;font-size:21px;line-height:28px;font-weight:700;color:#0f1215;">${e(content.announcement.subject)}</h2>` : ''}${content.announcement.body.trim() ? `<div style="background:#f5f4f1;border-radius:12px;padding:18px 20px;"><p style="margin:0;">${escapeEmailTextWithBreaks(content.announcement.body.trim())}</p></div>` : `<p>${e(content.paragraph)}</p>`}`
      : `<p>${e(content.paragraph)}</p>`;
    const ctaText = content.announcement ? 'View Announcement' : 'Open CrooHQ';
    const html = wrapEmail(`${renderEmailHeader({ title: headerTitle, logoUrl: logo.logoUrl, alt: logo.alt, location: loc.data.name })}<tr><td class="croo-content" style="padding:30px 32px;font-size:15px;line-height:23px;color:#0f1215;overflow-wrap:anywhere;">${renderEmailDateLine(postedLabel)}${bodyHtml}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;"><tr><td align="center"><a href="${e('https://croohq.com' + content.path)}" style="display:inline-block;background:#f58220;color:#ffffff;text-decoration:none;padding:13px 32px;border-radius:10px;font-size:15px;line-height:20px;font-weight:700;">${ctaText}</a></td></tr></table></td></tr>${renderEmailFooter({ note: `You're getting this because email is on for ${e(label)}, or push isn't set up on your phone. <a href="https://croohq.com/settings?section=notifications" style="color:#3a5f7d;text-decoration:underline;">Manage notifications</a>.` })}`);
    const queued = await client.rpc('queue_notification_email', { _user_id: p.id, _location_id: i.location_id, _type: i.notification_type, _ref: content.ref, _email: email, _subject: mailSubject, _html: html, _chat_id: key === 'chat_messages' ? content.chat : null });
    if (queued.error) throw new Error('notification_email_queue');
    if (queued.data === true) { counts.emailed++; if (fallback) counts.emailed_fallback++; }
  }
  console.log(JSON.stringify(counts));
  return counts;
}