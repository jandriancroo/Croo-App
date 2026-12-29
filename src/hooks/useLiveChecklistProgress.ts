import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Push instead of timers for checklist progress (Dash checklist card, Tasks history,
 * heatmap). Listens for checkmark changes (checklist_responses is already broadcast)
 * and refreshes only the progress queries that are on screen, at most once per
 * DEBOUNCE_MS no matter how many boxes get ticked at once.
 *
 * The broadcast only reaches people whose read policy allows the row, so a paired
 * punch clock iPad (which cannot read answers) never receives it: the punch clock
 * manager screen keeps its own timer.
 *
 * Screens keep a slow backup timer (BACKUP_REFRESH_MS) and refresh when the app comes
 * back to the screen, in case a push is missed while asleep or offline.
 */
export const BACKUP_REFRESH_MS = 5 * 60 * 1000;
const DEBOUNCE_MS = 1500;

/** Progress query keys refreshed on a checkmark change, by their first key part. */
export const LIVE_PROGRESS_KEYS = ['checklist-completion', 'completion-history', 'checklist-heatmap'] as const;

export function useLiveChecklistProgress(locationId: string | undefined) {
  const queryClient = useQueryClient();
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!locationId) return;
    const refresh = () => {
      if (timer.current != null) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        for (const key of LIVE_PROGRESS_KEYS) {
          void queryClient.invalidateQueries({ queryKey: [key], refetchType: 'active' });
        }
      }, DEBOUNCE_MS);
    };
    const channel = supabase
      .channel(`checklist-progress-${locationId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'checklist_responses' }, refresh)
      .subscribe();
    return () => {
      if (timer.current != null) window.clearTimeout(timer.current);
      timer.current = null;
      supabase.removeChannel(channel);
    };
  }, [locationId, queryClient]);
}
