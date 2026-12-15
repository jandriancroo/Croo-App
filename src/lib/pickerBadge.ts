// RC-165: mobile "Pick employee" list badge state (Ryan, Dec 15 2026).
// Display only. This store's numbers come from the sheet's own shifts; other-store numbers come
// from the cross-store flags (0158) the sheet already loads for the visible week, summed with
// otherStoreWeekTotals (src/lib/scheduleStoreTotals.ts). No new query, no writes.

import type { OtherStoreTotal } from "@/lib/scheduleStoreTotals";

export type PickerBadgeState = "none" | "thisStore" | "otherOnly" | "both";

export interface PickerBadge {
  state: PickerBadgeState;
  /** This store's shift count (distinct shifts) this week. */
  thisCount: number;
  /** This store's paid hours this week. */
  thisHours: number;
  /** Other stores' total paid hours this week. */
  otherHours: number;
  /** Other stores with at least one shift this week. */
  otherStores: OtherStoreTotal[];
  /** Chevron shows when the person has other-store shifts this week. */
  showChevron: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** "16" for whole hours, "7.5" otherwise (mockup style). */
export function fmtPickerHours(n: number): string {
  const v = r1(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function pickerBadge(
  thisCount: number,
  thisHours: number,
  otherStores: OtherStoreTotal[],
): PickerBadge {
  const otherHours = r1(otherStores.reduce((t, o) => t + o.hours, 0));
  const hasThis = thisCount > 0;
  const hasOther = otherStores.length > 0;
  const state: PickerBadgeState = hasThis && hasOther ? "both" : hasThis ? "thisStore" : hasOther ? "otherOnly" : "none";
  return {
    state,
    thisCount,
    thisHours: r1(thisHours),
    otherHours,
    otherStores,
    showChevron: hasOther,
  };
}

/** This store badge text, e.g. "2 shifts · 16 hrs". */
export function thisStoreBadgeText(count: number, hours: number): string {
  return `${count} shift${count === 1 ? "" : "s"} · ${fmtPickerHours(hours)} hrs`;
}

/**
 * Other-stores-only text (Jordan, Dec 15 2026): name the other store.
 * One other store: "at Sewell · 7.5 hrs". Two or more: the store with the most hours plus "+N",
 * e.g. "at Sewell +1 · 13.5 hrs". Ties break alphabetically. The name part is returned separately
 * so the UI can truncate a long store name while keeping "+N" and the hours visible.
 */
export function otherOnlyBadgeParts(otherStores: OtherStoreTotal[]): { prefix: string; name: string; suffix: string; hours: string } {
  const sorted = [...otherStores].sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const top = sorted[0];
  const extra = Math.max(0, sorted.length - 1);
  const total = r1(otherStores.reduce((t, o) => t + o.hours, 0));
  return {
    prefix: "at ",
    name: top?.name ?? "",
    suffix: extra > 0 ? ` +${extra}` : "",
    hours: ` · ${fmtPickerHours(total)} hrs`,
  };
}

export function otherOnlyBadgeText(otherStores: OtherStoreTotal[]): string {
  const p = otherOnlyBadgeParts(otherStores);
  return `${p.prefix}${p.name}${p.suffix}${p.hours}`;
}
