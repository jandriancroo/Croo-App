import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth, withTimeout } from '@/lib/auth';

// Unified roles list (in hierarchy order, highest to lowest)
export type AppRole = 'super_admin' | 'brand_admin' | 'org_admin' | 'admin' | 'manager' | 'shift_manager' | 'shift_manager_in_training' | 'scheduling_manager' | 'team_member';

// Display names for roles
export const ROLE_DISPLAY_NAMES: Record<AppRole, string> = {
  super_admin: 'Super Admin',
  brand_admin: 'Brand Admin',
  org_admin: 'Org Admin',
  admin: 'Admin',
  manager: 'Manager',
  shift_manager: 'Shift Manager',
  shift_manager_in_training: 'Shift Manager in Training',
  scheduling_manager: 'Scheduling Manager',
  team_member: 'Team Member',
};

// All roles for selection UIs (excluding super_admin which is system-only)
export const SELECTABLE_ROLES: AppRole[] = ['team_member', 'shift_manager_in_training', 'shift_manager', 'manager', 'admin', 'org_admin', 'brand_admin'];

// ---- Master role option lists for pickers (single source of truth) ----
// Build {value,label} options for any subset of roles, labels from ROLE_DISPLAY_NAMES.
export const buildRoleOptions = (roles: AppRole[]) =>
  roles.map((role) => ({ value: role, label: ROLE_DISPLAY_NAMES[role] }));

// Every selectable role, lowest → highest.
export const ROLE_OPTIONS = buildRoleOptions(SELECTABLE_ROLES);

// Location-level roles only (no org/brand admin) — schedule, checklists, tasks, chats.
export const ASSIGNABLE_ROLE_OPTIONS = buildRoleOptions([
  'team_member',
  'shift_manager_in_training',
  'shift_manager',
  'manager',
  'admin',
]);


export const ROLE_LOOKUP_TIMEOUT_MS = 10_000;

// Throws on error, timeout, or an empty answer so React Query retries instead of caching a fake role.
export const fetchUserRole = async (userId: string): Promise<AppRole> => {
  const { data, error } = await withTimeout(
    Promise.resolve(supabase.rpc('get_user_role', { _user_id: userId })),
    ROLE_LOOKUP_TIMEOUT_MS,
    'Role lookup timed out',
  );
  if (error) {
    console.error('[useUserRole] Error fetching role for user:', userId, error);
    throw error;
  }
  if (!data) throw new Error('Role lookup returned no role');
  return data as AppRole;
};

export const useUserRole = () => {
  const { user, loading: authLoading } = useAuth();

  const { data: role, isLoading: roleQueryLoading } = useQuery({
    queryKey: ['user-role', user?.id],
    queryFn: () => fetchUserRole(user!.id),
    retry: 3,
    // Keep the last good role only for the same user, never across a user switch.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey?.[1] === user?.id ? prev : undefined),
    enabled: !!user?.id,
    staleTime: 5 * 60 * 1000, // 5 minutes — picks up role changes reasonably fast
    gcTime: 1 * 60 * 60 * 1000, // Keep in memory for 1 hour
    refetchOnWindowFocus: true, // Refetch when user returns to app
  });

  const loading = authLoading || roleQueryLoading;

  // Helper checks - use cached role
  const isSuperAdmin = role === 'super_admin';
  const isBrandAdmin = role === 'brand_admin' || isSuperAdmin;
  const isOrgAdmin = role === 'org_admin' || isBrandAdmin;
  const isAdmin = role === 'admin' || isOrgAdmin;
  const canManageAllLocations = role === 'admin' || role === 'org_admin' || role === 'super_admin';
  const isManager = role === 'manager' || isAdmin;
  // Shift Manager in Training defaults to the same access as Shift Manager
  const isShiftManagerInTraining = role === 'shift_manager_in_training';
  const isShiftManager = role === 'shift_manager' || isShiftManagerInTraining || isManager;
  
  // Permission checks
  // Shift managers can SEE schedule/sales/labor but CANNOT edit schedule, manage templates, or view wages
  const canManageSchedule = isAdmin || isManager; // Edit/create shifts
  const canViewAllWages = isAdmin || isManager; // Shift managers cannot see pay info
  const canApproveRequests = isAdmin || isManager; // Manage availability requests
  const canEditChecklists = isAdmin || isManager;
  const canManageTemplates = isAdmin || isManager; // Shift/schedule templates
  const canCreateTasks = isAdmin || isManager; // Create and assign tasks
  const canViewTimecards = isAdmin || isManager; // View timecards/punch history
  // Scheduling Manager: a separate role (never manager-tier). Edits schedules but only ever sees
  // labor $ priced at the store blended rate — no individual pay.
  const isSchedulingManager = role === 'scheduling_manager';
  const canEditSchedule = canManageSchedule || isSchedulingManager;
  const wageMode: 'full' | 'blended' | 'none' = canViewAllWages ? 'full' : isSchedulingManager ? 'blended' : 'none';
  const canViewSalesAndLabor = isShiftManager; // Shift managers and above can see sales/labor
  const canViewAllProfiles = isShiftManager; // Shift managers and above can see all user profiles

  // Legacy alias for isManager (was isGeneralManager)
  const isGeneralManager = isManager;

  return { 
    role: role ?? null, 
    loading, 
    isSuperAdmin,
    isBrandAdmin,
    isOrgAdmin,
    isAdmin, 
    canManageAllLocations,
    isGeneralManager, // kept for backwards compatibility
    isShiftManager,
    isShiftManagerInTraining,
    isManager,
    canManageSchedule,
    isSchedulingManager,
    canEditSchedule,
    wageMode,
    canViewAllWages,
    canApproveRequests,
    canEditChecklists,
    canManageTemplates,
    canCreateTasks,
    canViewTimecards,
    canViewSalesAndLabor,
    canViewAllProfiles
  };
};
