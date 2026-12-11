/**
 * One counting rule for "X of Y done" on a checklist, shared by the Dash card
 * and aligned with the checklist screen (CompleteChecklist), which only counts
 * real tasks: section headers are dividers and are never counted — not in the
 * total and not in the done count.
 */
export interface CountableItem {
  id: string;
  item_type?: string | null;
  days_of_week?: number[] | null;
}

export function countChecklistCompletion(
  items: CountableItem[],
  answeredItemIds: Set<string>,
  opts: { isDynamic: boolean; currentDay: number },
): { expected: number; completed: number } {
  const tasks = items.filter((it) => {
    if (it.item_type === 'section_header') return false;
    // Dynamic lists only expect the items scheduled for today.
    return !opts.isDynamic || !!(it.days_of_week && it.days_of_week.includes(opts.currentDay));
  });
  return {
    expected: tasks.length,
    completed: tasks.filter((it) => answeredItemIds.has(it.id)).length,
  };
}
