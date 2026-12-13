import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';

/** True when the owner has "do not disturb when off the clock" switched on for this person's role. */
export function useMyDnd(): boolean {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!user?.id) { setOn(false); return; }
    let live = true;
    (supabase as any).rpc('my_dnd_on').then(({ data }: { data: unknown }) => { if (live) setOn(data === true); });
    return () => { live = false; };
  }, [user?.id]);
  return on;
}
