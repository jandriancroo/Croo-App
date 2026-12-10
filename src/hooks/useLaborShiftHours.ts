import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { LaborShiftHoursRow } from '@/lib/timeTracking/serverHours';

async function fetchOne(locationId: string, start: string, end: string): Promise<LaborShiftHoursRow[]> {
  const { data, error } = await supabase.rpc('labor_shifts' as any, { _location_id: locationId, _start: start, _end: end });
  if (error) throw error;
  return ((data as any[]) || []) as LaborShiftHoursRow[];
}

/** Server per-shift paid hours (labor_shifts) for one store (or several, merged) over a date range. */
export function useLaborShiftHours(locationId: string | string[] | undefined | null, start: string | undefined | null, end: string | undefined | null) {
  const ids = (Array.isArray(locationId) ? locationId : locationId ? [locationId] : []).filter(Boolean);
  return useQuery({
    queryKey: ['labor-shift-hours', ids.length === 1 ? ids[0] : ids.slice().sort().join(','), start, end],
    enabled: ids.length > 0 && !!start && !!end,
    queryFn: async () => {
      const parts = await Promise.all(ids.map((id) => fetchOne(id, start!, end!)));
      return parts.flat();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export const invalidateLaborShiftHours = (qc: QueryClient) => qc.invalidateQueries({ queryKey: ['labor-shift-hours'] });

/** Where this store's labor comes from ('punch_clock' | 'toast' | 'aloha' | ...), via labor_source_for. */
export function useLaborSource(locationId: string | undefined | null) {
  return useQuery({
    queryKey: ['labor-source-for', locationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('labor_source_for', { _location_id: locationId! });
      if (error) throw error;
      return data as string;
    },
    enabled: !!locationId,
    staleTime: 10 * 60 * 1000,
  });
}
