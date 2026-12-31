import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Applications submitted to this store in the last 48 hours. */
export function useNewApplicants(locationId: string | null | undefined, enabled: boolean): number {
  const { data } = useQuery({
    queryKey: ['new-applicants', locationId ?? null],
    enabled: !!locationId && enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const { count, error } = await supabase
        .from('job_applications')
        .select('id', { count: 'exact', head: true })
        .eq('location_id', locationId!)
        .eq('status', 'pending')
        .gt('submitted_at', since);
      if (error) { console.warn('[new-applicants]', error.message); return 0; }
      return count ?? 0;
    },
  });
  return enabled ? data ?? 0 : 0;
}
