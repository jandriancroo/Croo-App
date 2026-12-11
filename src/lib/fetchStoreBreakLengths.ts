import { supabase } from '@/integrations/supabase/client';
import type { StoreBreakLengths } from '@/lib/storeBreakLengths';

/**
 * One fresh read of a store's break lengths (labor_rules) for a save that is about to
 * stamp break notes. Any failure or missing row returns null = the old 30 meal / 10 rest.
 */
export async function fetchStoreBreakLengths(locationId: string | null | undefined): Promise<StoreBreakLengths | null> {
  if (!locationId) return null;
  try {
    const { data, error } = await supabase
      .from('labor_rules')
      .select('meal_break_duration, rest_break_duration')
      .eq('location_id', locationId)
      .maybeSingle();
    if (error) return null;
    return (data as StoreBreakLengths | null) ?? null;
  } catch {
    return null;
  }
}
