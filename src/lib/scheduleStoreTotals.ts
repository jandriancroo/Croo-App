// v3 schedule hours card: per-store week totals (Ryan, Dec 15 2026).
// Display only. Other-store shifts come from the read-only cross_location_shift_flags (0158) data the
// grid already loads for the visible week. Other-store hours = paid_hours from 0159, computed on the
// server with the OTHER store's own labor_rules. Fallback only if paid_hours is missing (0159 not applied
// yet): the same paidShiftHours rule with the viewed store's rules, as before.

import { paidShiftHours, type MealRules } from "@/utils/shiftUtils";
import type { CrossLocationFlag } from "@/hooks/useCrossLocationFlags";

export interface OtherStoreTotal {
  name: string;
  hours: number;
  /** True when any of this store's shifts in the week is a draft (unpublished). */
  pending: boolean;
}

/** Paid hours of one other-store shift: server paid_hours (other store's meal rules) when present. */
export function otherStoreShiftHours(f: CrossLocationFlag, fallbackRules: MealRules | null | undefined): number {
  if (f.paid_hours !== null && f.paid_hours !== undefined && f.paid_hours !== "") {
    const n = Number(f.paid_hours);
    if (Number.isFinite(n)) return n;
  }
  return paidShiftHours(f.start_time, f.end_time, fallbackRules);
}

/** Sum one employee's other-store shifts per store, within [start, end] (the visible week). */
export function otherStoreWeekTotals(
  flags: CrossLocationFlag[],
  userId: string,
  start: string,
  end: string,
  rules: MealRules | null | undefined,
): OtherStoreTotal[] {
  const byStore = new Map<string, OtherStoreTotal>();
  for (const f of flags) {
    if (f.user_id !== userId) continue;
    if (start && f.shift_date < start) continue;
    if (end && f.shift_date > end) continue;
    const cur = byStore.get(f.location_name) ?? { name: f.location_name, hours: 0, pending: false };
    cur.hours += otherStoreShiftHours(f, rules);
    if (!f.is_published) cur.pending = true;
    byStore.set(f.location_name, cur);
  }
  return [...byStore.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Same draft rule the grid cells use: schedule unpublished, or shift new/changed since the last publish. */
export function isGridShiftDraft(
  shift: any,
  isPublished: boolean,
  publishedSnapshot: any[] | null | undefined,
): boolean {
  if (!isPublished) return true;
  if (!publishedSnapshot || publishedSnapshot.length === 0) return false;
  const snap = publishedSnapshot.find((s: any) => s.id === shift.id);
  if (!snap) return true;
  return (
    snap.user_id !== shift.user_id ||
    snap.start_time !== shift.start_time ||
    snap.end_time !== shift.end_time ||
    snap.template_id !== shift.template_id ||
    snap.shift_date !== shift.shift_date ||
    snap.day_of_week !== shift.day_of_week
  );
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
