import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { LaborShiftHoursRow } from '@/lib/timeTracking/serverHours';

async function fetchOne(locationId: string, start: string, end: string): Promise<LaborShiftHoursRow[]> {
  const { data, error } = await supabase.rpc('labor_shifts', { _location_id: locationId, _start: start, _end: end });
  if (error) throw error;
  return (data || []) as LaborShiftHoursRow[];
}

/** YYYY-MM-DD shifted by n days (UTC calendar math, browser zone never matters). */
export function shiftDateStr(date: string, n: number): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Period edges: the browser files a punch under a day with its own cutoff, the server with
 * business_day_window, and they can disagree by a day at the period's first/last day. Fetch one
 * extra server day on each side; hours are looked up only by clock_in_punch_id, so a shift the
 * screen shows is always found and nothing outside the screen is ever added.
 */
export const paddedRange = (start: string, end: string) => ({ start: shiftDateStr(start, -1), end: shiftDateStr(end, 1) });

/** Server per-shift paid hours (labor_shifts) for one store (or several, merged) over a date range. */
export function useLaborShiftHours(locationId: string | string[] | undefined | null, start: string | undefined | null, end: string | undefined | null) {
  const ids = (Array.isArray(locationId) ? locationId : locationId ? [locationId] : []).filter(Boolean);
  return useQuery({
    queryKey: ['labor-shift-hours', ids.length === 1 ? ids[0] : ids.slice().sort().join(','), start, end],
    enabled: ids.length > 0 && !!start && !!end,
    queryFn: async () => {
      const r = paddedRange(start!, end!);
      const parts = await Promise.all(ids.map((id) => fetchOne(id, r.start, r.end)));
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
