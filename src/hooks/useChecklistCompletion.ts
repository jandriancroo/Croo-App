import { useQuery } from '@tanstack/react-query';
import { keepPreviousDataForSameStore } from '@/lib/locationSwitchCache';
import { supabase } from '@/integrations/supabase/client';
import { getDayOfWeekInTimezone } from '@/utils/timezoneUtils';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { getScorePeriodStart, isItemExpectedInPeriod } from '@/utils/checklistArchivePeriod';
import { countChecklistCompletion } from '@/lib/checklistCompletionCount';
import { checklistScorePeriod, isPeriodScored, type ChecklistScheduleFields } from '@/lib/taskHistory/schedule';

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
      const windows = [...periodWindow.values()];
      const monthStart = new Date(Math.min(...windows.map(w => w.start.getTime()), now.getTime()));
      const monthEnd = new Date(Math.max(...windows.map(w => w.end.getTime()), 0));

      const checklistIds = checklists.map(c => c.id);
      const dailyChecklistIds = checklists.filter(c => !periodWindow.has(c.id)).map(c => c.id);
      const monthlyChecklistIds = checklists.filter(c => periodWindow.has(c.id)).map(c => c.id);

      // ALL 3 QUERIES IN PARALLEL
      const [
        { data: allChecklistItems },
        { data: dailyResponses },
        { data: monthlyResponses }
      ] = await Promise.all([
        supabase
          .from('checklist_items')
          // Archived items are NOT filtered out here — the score for the current
          // period still expects an item the GM archived mid-period (see
          // checklistArchivePeriod.ts). Items archived before the period started
          // are dropped per-checklist below.
          .select('id, checklist_id, days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, item_type, order_index, deleted_at')
          .in('checklist_id', checklistIds),
        dailyChecklistIds.length > 0
          ? supabase
              .from('checklist_responses')
              .select(`
                id,
                item_id,
                created_at,
                checklist_submissions!inner(id, checklist_id, location_id, submitted_at)
              `)
              .in('checklist_submissions.checklist_id', dailyChecklistIds)
              .eq('checklist_submissions.location_id', locationId)
              .gte('created_at', periodStartBusiness.toISOString())
              .lte('created_at', periodEndBusiness.toISOString())
          : Promise.resolve({ data: [] as any[] }),
        monthlyChecklistIds.length > 0
          ? supabase
              .from('checklist_responses')
              .select(`
                id,
                item_id,
                created_at,
                checklist_submissions!inner(id, checklist_id, location_id, submitted_at)
              `)
              .in('checklist_submissions.checklist_id', monthlyChecklistIds)
              .eq('checklist_submissions.location_id', locationId)
              .gte('created_at', monthStart.toISOString())
              .lte('created_at', monthEnd.toISOString())
          : Promise.resolve({ data: [] as any[] }),

      ]);

      const allResponses = [...(dailyResponses || []), ...(monthlyResponses || [])];

      // Group items by checklist_id
      const itemsByChecklist = new Map<string, typeof allChecklistItems>();
      allChecklistItems?.forEach(item => {
        const existing = itemsByChecklist.get(item.checklist_id) || [];
        existing.push(item);
        itemsByChecklist.set(item.checklist_id, existing);
      });

      // Group responses by checklist_id
      const responsesByChecklist = new Map<string, typeof allResponses>();
      allResponses?.forEach((response: any) => {
        const cs = response.checklist_submissions;
        const checklistId = Array.isArray(cs) ? cs[0]?.checklist_id : cs?.checklist_id;
        if (checklistId) {
          const existing = responsesByChecklist.get(checklistId) || [];
          existing.push(response);
          responsesByChecklist.set(checklistId, existing);
        }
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

        const win = periodWindow.get(checklist.id);
        const periodStart = win ? win.start : periodStartBusiness;
        const periodEnd = win ? win.end : periodEndBusiness;

        const responses = (responsesByChecklist.get(checklist.id) || []).filter((r: any) => {
          const createdAt = new Date(r.created_at);
          return createdAt >= periodStart && createdAt <= periodEnd;
        });

        const answeredItemIds = new Set<string>();
        responses.forEach((r: any) => { if (r.item_id) answeredItemIds.add(r.item_id); });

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
    placeholderData: keepPreviousDataForSameStore(locationId),
  });

  const getCompletionData = (checklistId: string): CompletionEntry => {
    return completionData[checklistId] || { expected: 0, completed: 0 };
  };

  return { completionData, getCompletionData };
}
