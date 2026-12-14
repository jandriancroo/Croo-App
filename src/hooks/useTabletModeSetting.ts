import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Tablet mode on/off for the punch clock's store. Read fresh each time a person opens the punch
 * screen (refreshKey = that person's id), so an idle punch clock makes no extra requests.
 * Fails CLOSED: any error / missing column / no row = off = today's punch screen.
 */
export function useTabletModeSetting(locationId: string | null | undefined, refreshKey: string | null | undefined): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!locationId || !refreshKey) {
      setEnabled(false);
      return;
    }
    setEnabled(false);
    (async () => {
      const { data, error } = await supabase
        .from('location_settings')
        .select('tablet_mode_enabled')
        .eq('location_id', locationId)
        .maybeSingle();
      if (!cancelled) setEnabled(!error && (data as any)?.tablet_mode_enabled === true);
    })().catch(() => { if (!cancelled) setEnabled(false); });
    return () => { cancelled = true; };
  }, [locationId, refreshKey]);
  return enabled;
}
