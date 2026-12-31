import { useQuery } from '@tanstack/react-query';
import { sysDb } from '@/pages/system-admin/db';
import { useAuth } from '@/lib/auth';

/** True for the super admin and anyone granted System Admin. The database checks this
 *  again on every panel read; this only decides what to show. */
export const useSystemAdmin = () => {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['am-system-admin', user?.id],
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await sysDb.rpc('am_system_admin');
      if (error) return false;
      return data === true;
    },
  });
  return { isSystemAdmin: q.data === true, loading: q.isPending && !!user };
};
