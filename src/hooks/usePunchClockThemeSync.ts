import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';

// Keeps an open punch clock's theme current without a reload (theme wiring fix 3).
//  - Main path: one realtime channel, filtered to this store, on location_settings (saved theme +
//    Birthday Events) and punch_clock_templates (theme edits + schedules).
//  - Backup: a light re-read every 60 s, plus an immediate re-read when the socket reconnects, the
//    network comes back, or the screen becomes visible again.
// It only calls refresh(); the punch clock re-reads theme data and applies it in place. It never
// touches the session, PIN pad or punch state. Everything is cleaned up on unmount / store change.

export const THEME_POLL_MS = 60 * 1000;
export const THEME_EVENT_DEBOUNCE_MS = 500;

type ChannelLike = {
  on: (...args: any[]) => ChannelLike;
  subscribe: (cb?: (status: string) => void) => ChannelLike;
};
export type ThemeSyncClient = {
  channel: (name: string) => ChannelLike;
  removeChannel: (ch: any) => unknown;
};

export function usePunchClockThemeSync(
  locationId: string | null | undefined,
  refresh: () => void,
  client: ThemeSyncClient = supabase as unknown as ThemeSyncClient,
) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!locationId) return;
    let disposed = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const run = () => { if (!disposed) refreshRef.current(); };
    const soon = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(run, THEME_EVENT_DEBOUNCE_MS);
    };

    let lostConnection = false;
    const filter = `location_id=eq.${locationId}`;
    const channel = client
      .channel(`punch-clock-theme:${locationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'location_settings', filter }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'punch_clock_templates', filter }, soon)
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          if (lostConnection) run(); // missed events while the socket was down
          lostConnection = false;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          lostConnection = true;
        }
      });

    const poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      run();
    }, THEME_POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', run);

    return () => {
      disposed = true;
      if (debounce) clearTimeout(debounce);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', run);
      client.removeChannel(channel);
    };
  }, [locationId, client]);
}
