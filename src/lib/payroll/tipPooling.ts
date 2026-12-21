import { supabase } from '@/integrations/supabase/client';

/**
 * Per-store tip pooling switch (location_settings.tip_pooling_enabled, 0160).
 * Default ON: a missing row, a NULL, or a failed read (e.g. column not there yet)
 * all mean "on", so existing stores behave exactly as before.
 */
export function tipPoolingFromRow(row: { tip_pooling_enabled?: boolean | null } | null | undefined): boolean {
  return row?.tip_pooling_enabled !== false;
}

export async function fetchTipPoolingEnabled(locationId: string | null | undefined): Promise<boolean> {
  if (!locationId) return true;
  try {
    const { data, error } = await (supabase as any)
      .from('location_settings')
      .select('tip_pooling_enabled')
      .eq('location_id', locationId)
      .maybeSingle();
    if (error) return true;
    return tipPoolingFromRow(data);
  } catch {
    return true;
  }
}

/**
 * Whether closing a pay period should call the POS tip sync.
 * Off switch wins over everything (first close and explicit resync).
 * Otherwise unchanged: sync on the first close, or when a resync is explicitly asked.
 */
export function shouldSyncTipsOnClose(args: {
  tipPoolingEnabled: boolean;
  resyncTips?: boolean;
  hasBeenClosedBefore: boolean;
}): boolean {
  if (!args.tipPoolingEnabled) return false;
  return args.resyncTips === true || !args.hasBeenClosedBefore;
}
