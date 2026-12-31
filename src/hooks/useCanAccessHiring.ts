import { useUserRole } from '@/hooks/useUserRole';
import { useRolePermissions } from '@/hooks/useRolePermissions';

/** Who can open the Hiring page. Hiring chats live there for these people. */
export function useCanAccessHiring() {
  const { isOrgAdmin, isBrandAdmin, isSuperAdmin, loading: roleLoading } = useUserRole();
  const { hasPermission, loading: permissionsLoading } = useRolePermissions();
  const loading = roleLoading || permissionsLoading;
  const canAccess = !loading && (isOrgAdmin || isBrandAdmin || isSuperAdmin || hasPermission('manage_hiring'));
  return { canAccess, loading };
}
