import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';

export interface InboxItem {
  id: string;
  notification_type: string;
  headline: string;
  link_url: string | null;
  held: boolean;
  created_at: string;
  seen_at: string | null;
  location_id?: string | null;
}

/** The person's own alerts list (headline only). Works whether or not do-not-disturb is on. */
export function useNotificationInbox(limit = 100) {
  const { user } = useAuth();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user?.id) { setItems([]); setLoading(false); return; }
    const { data } = await (supabase as any).from('notification_inbox')
      .select('id,notification_type,headline,link_url,held,created_at,seen_at,location_id')
      .eq('user_id', user.id).order('created_at', { ascending: false }).limit(limit);
    setItems((data || []) as InboxItem[]);
    setLoading(false);
  }, [user?.id, limit]);

  useEffect(() => { refresh(); }, [refresh]);

  const markSeen = useCallback(async (ids?: string[]) => {
    await (supabase as any).rpc('mark_inbox_seen', { _ids: ids ?? null });
    setItems(prev => prev.map(i => (!ids || ids.includes(i.id)) && !i.seen_at ? { ...i, seen_at: new Date().toISOString() } : i));
  }, []);

  return { items, unseen: items.filter(i => !i.seen_at), loading, refresh, markSeen };
}

export const formatInboxStamp = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
