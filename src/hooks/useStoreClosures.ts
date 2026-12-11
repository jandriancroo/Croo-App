import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { isHolidayKey, NO_CLOSURES, type HolidayKey, type StoreClosures } from '@/lib/storeClosures';

/**
 * Reads one store's closures (migration 0143: location_closures + location_holiday_closures).
 * Before 0143 is applied the tables don't exist: every read error just means "no closures"
 * (tableMissing tells Store Settings to show a "not turned on yet" note instead of crashing).
 */
export const storeClosuresKey = (locationId?: string | null) => ['store-closures', locationId ?? null] as const;

export interface StoreClosuresResult extends StoreClosures {
  tableMissing: boolean;
}

/** Missing table / relation errors from PostgREST or Postgres. */
export function isMissingTableError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST204') return true;
  return /does not exist|could not find the table|schema cache/i.test(e.message ?? '');
}

export async function fetchStoreClosures(locationId: string): Promise<StoreClosuresResult> {
  const db = supabase as any;
  try {
    const [one, hol] = await Promise.all([
      db.from('location_closures').select('closure_date,label').eq('location_id', locationId).order('closure_date'),
      db.from('location_holiday_closures').select('holiday_key').eq('location_id', locationId),
    ]);
    const missing = isMissingTableError(one.error) || isMissingTableError(hol.error);
    return {
      oneOff: one.error ? [] : ((one.data ?? []) as { closure_date: string; label: string | null }[]),
      holidayKeys: hol.error ? [] : ((hol.data ?? []) as { holiday_key: string }[]).map((r) => r.holiday_key).filter(isHolidayKey) as HolidayKey[],
      tableMissing: missing,
    };
  } catch {
    return { ...NO_CLOSURES, tableMissing: true };
  }
}

export function useStoreClosures(locationId?: string | null) {
  const query = useQuery({
    queryKey: storeClosuresKey(locationId),
    enabled: !!locationId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchStoreClosures(locationId!),
  });
  return {
    closures: (query.data ?? { ...NO_CLOSURES, tableMissing: false }) as StoreClosuresResult,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

export function useInvalidateStoreClosures() {
  const qc = useQueryClient();
  return (locationId?: string | null) => qc.invalidateQueries({ queryKey: storeClosuresKey(locationId) });
}
