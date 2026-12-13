// The ONE "should this push go to this person" rule (enabled + "From home").
// Pure: send-push-notification feeds it rows it already read; tests cover it in src/lib/notificationGate.test.ts.
// "From home" = deliver while NOT clocked in at the alert's store (who's clocked in comes only from _shared/onClock.ts).

/** Sent types that share one settings row with another key. */
export const SETTINGS_ALIAS: Record<string, string> = {
  late_arrival: 'late_arrivals',
  toast_late_clock_in: 'late_arrivals',
  late_arrival_self: 'personal',
  no_call_no_show_self: 'personal',
  cert_expiring_self: 'personal',
  no_call_no_show: 'late_arrivals',
  overdue_checklist: 'overdue_checklists',
  monthly_checklist: 'overdue_checklists',
  certificate_expiry: 'certification_expiring',
  shift_reminders: 'schedule_updates',
  schedule_published: 'schedule_updates',
  shift_offer: 'shift_approvals',
  safe_count: 'cash_safe_count',
  drawer_count: 'cash_drawer_count',
};

export const settingsKey = (type: string) => SETTINGS_ALIAS[type] ?? type;

/** About-you types: always on, always from home; nobody can turn them off. */
export const LOCKED_KEYS = new Set([
  'announcements',
  'schedule_updates',
  'shift_approvals',
  'certification_expiring',
  'employee_write_up',
  'read_and_sign',
  'training_approval',
  'personal',
  // Equipment check (same unit failed temp checks 2 days in a row): food safety,
  // always delivered to the managers the server picked, at the store or from home.
  'equipment_check',
]);

/** Store-status types. Shift managers and team members default to NOT getting these from home. */
export const STORE_STATUS_KEYS = new Set([
  'day_part_pulse',
  'hourly_sales_pulse',
  'overdue_checklists',
  'late_arrivals',
  'shift_overstay',
  'toast_no_clock_out',
  'toast_robot_down',
  'vendor_sku_health',
  'alarm_task',
]);

export const PULSE_KEYS = new Set(['day_part_pulse', 'hourly_sales_pulse']);

const FLOOR_ROLES = new Set(['team_member', 'shift_manager', 'shift_manager_in_training']);

/** Do-not-disturb ("off-the-clock") rule, California: alerts that ask the person to DO something are held
 *  (not pushed, not emailed) while they are not clocked in. Held alerts go to the person's alerts list instead.
 *  Matches by the exact sent type (not settingsKey), so up-for-grabs offers (shift_offer 'offered') stay safe. */
export const DND_BLOCKED_TYPES = new Set([
  // task / checklist alerts
  'overdue_checklists', 'overdue_checklist', 'monthly_checklist', 'checklist_nudge',
  'task_assigned', 'alarm_task', 'quick_task', 'quick_nudge', 'qr_task_report',
  // things to read / sign / approve / check
  'read_and_sign', 'training_approval', 'equipment_check', 'employee_write_up', 'logbook_employee_write_up',
  'announcement_reminder', 'unread_announcement',
  // chat (cannot tell what kind of message it is) and hiring paperwork
  'chat_messages', 'hiring_message', 'hiring_doc_uploaded',
]);

/** Roles never held by DND: the owner's own roles. */
export const DND_EXEMPT_ROLES = new Set(['org_admin', 'super_admin']);

/** True when this exact alert is one DND may hold. A manager approving a claimed shift is blocked; offers are not. */
export function isDndBlocked(type: string, data?: Record<string, unknown> | null): boolean {
  if (DND_BLOCKED_TYPES.has(type)) return true;
  const kind = data?.kind;
  return (type === 'shift_approvals' || type === 'shift_offer') && (data?.type === 'shift_offer' || type === 'shift_offer') && kind === 'claimed';
}

export const isLocked = (type: string) => LOCKED_KEYS.has(settingsKey(type));

/** Role default for "From home" when no saved role row exists. */
export function defaultFromHome(role: string | null | undefined, type: string): boolean {
  return !(STORE_STATUS_KEYS.has(settingsKey(type)) && FLOOR_ROLES.has(role || ''));
}

/** Same rule as the app's useTeamSalesVisibility: shift manager and up always; team members only with view_sales. */
export function roleCanSeeSales(role: string | null | undefined, teamMemberViewSales: boolean): boolean {
  if (!role) return false;
  if (role === 'team_member') return teamMemberViewSales;
  return true;
}

export type GateInput = {
  type: string;
  role: string | null;
  roleEnabled?: boolean | null;
  roleFromHome?: boolean | null;
  userPush?: boolean | null;
  userFromHome?: boolean | null;
  /** false only when a legacy notification_preferences column is explicitly false. */
  legacyEnabled?: boolean | null;
  teamMemberViewSales?: boolean;
  /** null = unknown (no store on the alert, or the lookup failed): the clock check is skipped. */
  clockedIn: boolean | null;
  /** DND is switched on for this person's role in their organization. */
  dndOn?: boolean;
  /** The alert's data payload (only its `type`/`kind` are read). */
  data?: Record<string, unknown> | null;
};

export type GateResult = { send: boolean; reason: string };

export function gateRecipient(i: GateInput): GateResult {
  const key = settingsKey(i.type);
  // Off the clock (or can't tell) + DND on + a blocked kind of alert: hold it for the alerts list. Overrides "locked".
  if (i.dndOn && !DND_EXEMPT_ROLES.has(i.role || '') && isDndBlocked(i.type, i.data) && i.clockedIn !== true) {
    return { send: false, reason: 'dnd_held' };
  }
  if (LOCKED_KEYS.has(key)) return { send: true, reason: 'locked' };
  if (PULSE_KEYS.has(key) && !roleCanSeeSales(i.role, !!i.teamMemberViewSales)) return { send: false, reason: 'no_view_sales' };
  const enabled = i.userPush ?? i.roleEnabled ?? true;
  if (!enabled || i.legacyEnabled === false) return { send: false, reason: 'disabled' };
  const fromHome = i.userFromHome ?? i.roleFromHome ?? defaultFromHome(i.role, key);
  if (!fromHome && i.clockedIn === false) return { send: false, reason: 'not_clocked_in' };
  return { send: true, reason: fromHome ? 'ok' : (i.clockedIn === null ? 'clock_unknown' : 'clocked_in') };
}
