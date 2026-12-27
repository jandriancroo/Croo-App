import { dynamicItemShowsOn, type DynamicItemScheduleFields } from '@/lib/taskHistory/schedule';

/**
 * One counting rule for "X of Y done" on a checklist, shared by the Dash card
 * and aligned with the checklist screen (CompleteChecklist), which only counts
 * real tasks: section headers are dividers and are never counted — not in the
 * total and not in the done count.
 */
export interface CountableItem extends DynamicItemScheduleFields {
  id: string;
  item_type?: string | null;
}

export function countChecklistCompletion(
  items: CountableItem[],
  answeredItemIds: Set<string>,
  opts: { isDynamic: boolean; currentDay: number; dateStr?: string },
): { expected: number; completed: number } {
  const tasks = items.filter((it) => {
    if (it.item_type === 'section_header') return false;
    if (!opts.isDynamic) return true;
    // Dynamic lists only expect items due on the target date (honoring weekly, biweekly, monthly weekday).
    if (opts.dateStr) return dynamicItemShowsOn(it, opts.dateStr);
    return !!(it.days_of_week && it.days_of_week.includes(opts.currentDay));
  });
  return {
    expected: tasks.length,
    completed: tasks.filter((it) => answeredItemIds.has(it.id)).length,
  };
}
