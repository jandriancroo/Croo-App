import { useQuery } from '@tanstack/react-query';
import { keepPreviousDataForSameStore } from '@/lib/locationSwitchCache';
import { supabase } from '@/integrations/supabase/client';
import { getDayOfWeekInTimezone } from '@/utils/timezoneUtils';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { getScorePeriodStart, isItemExpectedInPeriod } from '@/utils/checklistArchivePeriod';
import { countChecklistCompletion } from '@/lib/checklistCompletionCount';
import { checklistScorePeriod, isPeriodScored, type ChecklistScheduleFields } from '@/lib/taskHistory/schedule';
import { BACKUP_REFRESH_MS, useLiveChecklistProgress } from '@/hooks/useLiveChecklistProgress';

interface Checklist extends ChecklistScheduleFields {
  id: string;
  frequency: string;
  template_type: string | null;
}

/** Device-local window for a yyyy-MM-dd range (same convention as the old month window). */
const localWindow = (start: string, end: string) => {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  return { start: new Date(sy, sm - 1, sd, 0, 0, 0, 0), end: new Date(ey, em - 1, ed, 23, 59, 59, 999) };
};

interface CompletionEntry {
  expected: number;
  completed: number;
}

/**
 * Fetches checklist completion data using React Query for caching.
 * Returns getCompletionData(checklistId) helper function.
 */
export function useChecklistCompletion(
  checklists: Checklist[],
  locationId: string | undefined,
) {
  const { timezone, closeTime, getBusinessDateInTimezone, getBusinessDayRangeInTimezone, loading: timezoneLoading } = useLocationTimezone();
  // Refresh when a box is ticked (push), not on a timer.
  useLiveChecklistProgress(locationId);

  const { data: completionData = {} } = useQuery({
    queryKey: ['checklist-completion', locationId, closeTime, checklists.map(c => c.id).join(',')],
    queryFn: async (): Promise<Record<string, CompletionEntry>> => {
      if (!checklists.length || !locationId) return {};

      const businessDateStr = getBusinessDateInTimezone();
      const currentDay = getDayOfWeekInTimezone(timezone);
      const { start: periodStartBusiness, end: periodEndBusiness } = getBusinessDayRangeInTimezone(businessDateStr);

      // Week/month/quarter period per list ("Last N days" lists score once per period).
      // Device-local calendar date — same convention the old month window used.
      const now = new Date();
      const deviceToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const periodWindow = new Map<string, { start: Date; end: Date }>();
      for (const c of checklists) {
        if (!isPeriodScored(c)) continue;
        const p = checklistScorePeriod(c, deviceToday);
        periodWindow.set(c.id, localWindow(p.start, p.end));
      }
      const checklistIds = checklists.map(c => c.id);

      // Each list's scoring window: its week/month/quarter period, or today's business day.
      // The server returns the distinct answered item ids inside each window, one row per
      // checklist, so the API's max-rows cap can never cut the count short (it did for
      // week/month lists at busy stores when every answer row was fetched here).
      const windowFor = (id: string) => periodWindow.get(id) ?? { start: periodStartBusiness, end: periodEndBusiness };
      const windowsArg = checklistIds.map(id => {
        const w = windowFor(id);
        return { checklist_id: id, start_at: w.start.toISOString(), end_at: w.end.toISOString() };
      });

      const [
        { data: allChecklistItems },
        answeredResult,
      ] = await Promise.all([
        supabase
          .from('checklist_items')
          // Archived items are NOT filtered out here — the score for the current
          // period still expects an item the GM archived mid-period (see
          // checklistArchivePeriod.ts). Items archived before the period started
          // are dropped per-checklist below.
          .select('id, checklist_id, days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, item_type, order_index, deleted_at')
          .in('checklist_id', checklistIds),
        supabase.rpc('get_checklist_answered_items' as any, {
          _location_id: locationId,
          _windows: windowsArg,
        } as any),
      ]);

      // A failed read must not look like "nothing done" — throw so React Query keeps the last good numbers.
      if (answeredResult.error) throw answeredResult.error;
      const answeredByChecklist = new Map<string, Set<string>>();
      ((answeredResult.data as { checklist_id: string; item_ids: string[] | null }[] | null) || []).forEach(row => {
        answeredByChecklist.set(row.checklist_id, new Set(row.item_ids || []));
      });

      // Group items by checklist_id
      const itemsByChecklist = new Map<string, typeof allChecklistItems>();
      allChecklistItems?.forEach(item => {
        const existing = itemsByChecklist.get(item.checklist_id) || [];
        existing.push(item);
        itemsByChecklist.set(item.checklist_id, existing);
      });

      const dataMap: Record<string, CompletionEntry> = {};

      for (const checklist of checklists) {
        const allItems = (itemsByChecklist.get(checklist.id) || []) as any[];

        // Archive rule: an item archived AFTER this period started still counts as
        // expected (the hole is the GM's miss). Archived before → not expected.
        const scoreStart = getScorePeriodStart({
          templateType: checklist.template_type,
          frequency: checklist.frequency,
          businessDateStr,
          dayOfWeekMon0: currentDay,
          timezone,
          closeTime,
          schedule: checklist,
        });
        const checklistItems = allItems.filter((it) => isItemExpectedInPeriod(it, scoreStart));

        // Already limited to this list's own window on the server.
        const answeredItemIds = answeredByChecklist.get(checklist.id) ?? new Set<string>();

        // Same rule as the checklist screen (CompleteChecklist): section headers
        // are dividers, not tasks, so they are in neither expected nor completed.
        const { expected, completed } = countChecklistCompletion(checklistItems, answeredItemIds, {
          isDynamic: checklist.template_type === 'dynamic',
          currentDay,
          dateStr: businessDateStr,
        });

        dataMap[checklist.id] = {
          expected,
          completed,
        };
      }


      return dataMap;
    },
    enabled: !timezoneLoading && checklists.length > 0 && !!locationId,
    staleTime: 30 * 1000, // 30s cache — completion data changes when user submits
    refetchInterval: BACKUP_REFRESH_MS, // backup only; checkmark pushes refresh it right away
    placeholderData: keepPreviousDataForSameStore(locationId),
  });

  const getCompletionData = (checklistId: string): CompletionEntry => {
    return completionData[checklistId] || { expected: 0, completed: 0 };
  };

  return { completionData, getCompletionData };
}
