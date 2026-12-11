import { checklistScorePeriod, type ChecklistScheduleFields } from '@/lib/taskHistory/schedule';

/**
 * Which shared copy (submission window) crew land on when opening a Standard
 * list on `dateStr`. Lists scored over a whole week / month / quarter share one
 * copy for that period; everything else gets one copy per day.
 */
export function sharedCopyWindow(c: ChecklistScheduleFields, dateStr: string) {
  return checklistScorePeriod(c, dateStr);
}

export interface SharedCopyCandidate {
  id: string;
  submitted_at: string;
  checklist_responses?: { created_at: string }[] | null;
}

const ts = (d: string | Date) => (d instanceof Date ? d : new Date(d)).getTime();

/**
 * Which existing shared copy to reuse when someone opens a list, or null if none
 * (the caller then creates a fresh one). Candidates are newest-first.
 *
 * `window` is the STORE's business day (daily lists) or period (week/month/quarter),
 * never the viewer's device clock. `calendarDayStart` is the store's midnight: an
 * overnight store's business day starts after midnight (Sewell: 1 AM), so a copy a
 * manager opened at 12:03 AM is stamped before the window, yet it is today's copy
 * as soon as any response on it was checked inside the window — the same rule the
 * Dash uses (responses by time).
 *
 * Daily: match = created in the window, OR created since the store's midnight with
 * at least one response inside the window. Pick the copy with the most responses
 * inside the window (a blank copy made later never beats the real one).
 * Period lists: match = created in the period; pick the most responses overall.
 */
export function pickSharedCopy(
  candidates: SharedCopyCandidate[],
  opts: { windowStart: Date; windowEnd: Date; calendarDayStart?: Date; daily: boolean },
): string | null {
  const { windowStart, windowEnd, calendarDayStart, daily } = opts;
  let best: { id: string; count: number } | null = null;
  for (const c of candidates) {
    const created = ts(c.submitted_at);
    const rs = c.checklist_responses || [];
    const inWindow = rs.filter((r) => ts(r.created_at) >= ts(windowStart) && ts(r.created_at) <= ts(windowEnd)).length;
    const createdInWindow = created >= ts(windowStart) && created <= ts(windowEnd);
    let matches: boolean;
    let count: number;
    if (daily) {
      const sinceMidnight = calendarDayStart ? created >= ts(calendarDayStart) && created <= ts(windowEnd) : false;
      matches = createdInWindow || (sinceMidnight && inWindow > 0);
      count = inWindow;
    } else {
      matches = createdInWindow;
      count = rs.length;
    }
    if (!matches) continue;
    if (!best || count > best.count) best = { id: c.id, count };
  }
  return best ? best.id : null;
}
