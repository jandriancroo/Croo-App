/**
 * One source for the "Edited" / "Edited by [First Name]" badge on Time Tracking (By Day AND By Employee),
 * plus the plain-words list of edits shown when the badge is clicked.
 * Read-only display helpers: nothing here changes punches, hours or pay.
 */
import { formatInTimeZone } from 'date-fns-tz';

/** time_punch_history (migration 0141) started recording on this date (Dec 10, 2026, 9:16 PM PT). */
export const PUNCH_HISTORY_NOTE = 'Detailed before/after history began Dec 10, 2026.';

export interface EditedInfo {
  hasManualEdit: boolean;
  /** First name of the most recent editor, or null when the name is unknown. Self-edits are included. */
  editedByName: string | null;
  /** 'Edited' or 'Edited by Dave'. null when nothing was edited. */
  label: string | null;
}

export function getEditedInfo(dayPunches: any[] | null | undefined): EditedInfo {
  const edited = (dayPunches || []).filter((p) => p && p.edited_by);
  if (edited.length === 0) return { hasManualEdit: false, editedByName: null, label: null };
  // Most recent edit wins; punches with no edited_at keep their original order.
  const latest = edited.reduce((best, p) =>
    String(p.edited_at || '') > String(best.edited_at || '') ? p : best, edited[0]);
  const named = latest.edited_by_name ? latest : edited.find((p) => p.edited_by_name) || latest;
  const first = named.edited_by_name ? String(named.edited_by_name).trim().split(/\s+/)[0] : '';
  const editedByName = first || null;
  return { hasManualEdit: true, editedByName, label: `Edited${editedByName ? ` by ${editedByName}` : ''}` };
}

export const PUNCH_TYPE_LABEL: Record<string, string> = {
  clock_in: 'Clock In',
  clock_out: 'Clock Out',
  break_start: 'Break Start',
  break_end: 'Break End',
};
export const punchTypeLabel = (t: string | null | undefined) =>
  (t && PUNCH_TYPE_LABEL[t]) || (t ? t.replace(/_/g, ' ') : 'Punch');

export interface HistoryRow {
  id: string;
  event_at: string;
  action: 'insert' | 'update' | 'delete' | 'schedule_change' | string;
  actor_id: string | null;
  actor_source: string;
  punch_id: string;
  old_punch_type: string | null;
  old_punch_time: string | null;
  old_notes: string | null;
  new_punch_type: string | null;
  new_punch_time: string | null;
  new_notes: string | null;
}

export interface EditLine {
  key: string;
  kind: 'edited' | 'added' | 'deleted' | 'legacy';
  /** e.g. 'Clock In' */
  punch: string;
  /** e.g. 'Clock In: 10:02 AM → 9:38 AM' (history) or 'Clock In at 9:38 AM' (legacy). */
  text: string;
  editor: string | null;
  /** Formatted "Dec 10, 9:16 PM" in the store's time zone. */
  when: string | null;
  /** Legacy only: when the punch row was first created. */
  createdAt?: string | null;
}

const fmtTime = (iso: string | null | undefined, tz: string) =>
  iso ? formatInTimeZone(new Date(iso), tz, 'h:mm a') : '—';
const fmtWhen = (iso: string | null | undefined, tz: string) =>
  iso ? formatInTimeZone(new Date(iso), tz, 'MMM d, h:mm a') : null;

/** Turns one history row into a readable line, or null when the row isn't a visible edit (kiosk taps, shift-link-only changes). */
export function historyRowToLine(h: HistoryRow, tz: string, nameOf: (id: string | null) => string | null): EditLine | null {
  const editor = nameOf(h.actor_id);
  const when = fmtWhen(h.event_at, tz);
  if (h.action === 'insert') {
    if (h.actor_source === 'kiosk') return null; // the employee's own original tap, not an edit
    return {
      key: h.id, kind: 'added', punch: punchTypeLabel(h.new_punch_type), editor, when,
      text: `Added ${punchTypeLabel(h.new_punch_type)} at ${fmtTime(h.new_punch_time, tz)}`,
    };
  }
  if (h.action === 'delete') {
    return {
      key: h.id, kind: 'deleted', punch: punchTypeLabel(h.old_punch_type), editor, when,
      text: `Deleted ${punchTypeLabel(h.old_punch_type)} (was ${fmtTime(h.old_punch_time, tz)})`,
    };
  }
  if (h.action === 'update') {
    const typeChanged = h.old_punch_type !== h.new_punch_type;
    const timeChanged = h.old_punch_time !== h.new_punch_time
      && new Date(h.old_punch_time || 0).getTime() !== new Date(h.new_punch_time || 0).getTime();
    const notesChanged = (h.old_notes || '') !== (h.new_notes || '');
    if (!typeChanged && !timeChanged && !notesChanged) return null;
    const parts: string[] = [];
    if (typeChanged) parts.push(`${punchTypeLabel(h.old_punch_type)} → ${punchTypeLabel(h.new_punch_type)} (type)`);
    if (timeChanged) parts.push(`${punchTypeLabel(h.new_punch_type)}: ${fmtTime(h.old_punch_time, tz)} → ${fmtTime(h.new_punch_time, tz)}`);
    if (!typeChanged && !timeChanged && notesChanged) parts.push(`${punchTypeLabel(h.new_punch_type)}: note changed`);
    return { key: h.id, kind: 'edited', punch: punchTypeLabel(h.new_punch_type), editor, when, text: parts.join('; ') };
  }
  return null;
}

/**
 * Builds the click-through list: history rows first (newest last = reading order), then, for every edited punch
 * with no history row, one legacy line from the punch itself.
 */
export function buildEditLines(
  dayPunches: any[],
  history: HistoryRow[] | null | undefined,
  tz: string,
  nameOf: (id: string | null) => string | null,
): { lines: EditLine[]; hasLegacy: boolean } {
  const rows = [...(history || [])].sort((a, b) => String(a.event_at).localeCompare(String(b.event_at)));
  const covered = new Set(rows.filter((h) => h.action === 'update' || h.action === 'insert' || h.action === 'delete').map((h) => h.punch_id));
  const lines: EditLine[] = [];
  rows.forEach((h) => { const l = historyRowToLine(h, tz, nameOf); if (l) lines.push(l); });

  const legacy: EditLine[] = [];
  [...(dayPunches || [])].sort((a, b) => String(a?.edited_at || '').localeCompare(String(b?.edited_at || ''))).forEach((p) => {
    if (!p?.edited_by || covered.has(p.id)) return;
    const label = punchTypeLabel(p.punch_type);
    legacy.push({
      key: `legacy-${p.id}`, kind: 'legacy', punch: label,
      text: `${label} now ${fmtTime(p.punch_time, tz)}`,
      editor: p.edited_by_name || nameOf(p.edited_by),
      when: fmtWhen(p.edited_at, tz),
      createdAt: fmtWhen(p.created_at, tz),
    });
  });
  return { lines: [...legacy, ...lines], hasLegacy: legacy.length > 0 };
}
