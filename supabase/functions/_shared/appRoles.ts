// SERVER MIRROR of the app's role list in src/hooks/useUserRole.tsx (highest -> lowest) and its
// display names. src/lib/coverCandidates.test.ts fails if this ever drifts from the app's list.
export const APP_ROLE_ORDER = ['super_admin', 'brand_admin', 'org_admin', 'admin', 'manager', 'shift_manager', 'shift_manager_in_training', 'scheduling_manager', 'team_member'];
export const APP_ROLE_NAMES: Record<string, string> = {
  super_admin: 'Super Admin', brand_admin: 'Brand Admin', org_admin: 'Org Admin', admin: 'Admin', manager: 'Manager',
  shift_manager: 'Shift Manager', shift_manager_in_training: 'Shift Manager in Training', scheduling_manager: 'Scheduling Manager', team_member: 'Team Member',
};

// ONE PERSON = ONE ROLE (Dec 14, 2026). Until the one-role cleanup runs (drizzle 0151) some people still have
// two rows (team_member + their real role). Every reader picks the HIGHEST, never "whichever row came back first".
// Order = APP_ROLE_ORDER, with the database's get_user_role tiers for the two roles the app list leaves out
// (general_manager = manager tier, fbc = between org_admin and brand_admin). Unknown roles rank last.
const RANK_EXTRA: Record<string, number> = { general_manager: APP_ROLE_ORDER.indexOf('manager'), fbc: APP_ROLE_ORDER.indexOf('org_admin') - 0.5 };
export function roleRank(role: string): number {
  const i = APP_ROLE_ORDER.indexOf(role);
  if (i !== -1) return i;
  return role in RANK_EXTRA ? RANK_EXTRA[role] : APP_ROLE_ORDER.length;
}

// Highest role by the app's role order (highest -> lowest). No rows -> null.
export function highestRole(roles: (string | null | undefined)[]): string | null {
  const list = roles.filter((r): r is string => typeof r === 'string' && r.length > 0);
  if (!list.length) return null;
  return [...list].sort((a, b) => roleRank(a) - roleRank(b) || (a < b ? -1 : a > b ? 1 : 0))[0];
}

// user_roles rows (user_id, role) -> Map(user_id -> highest role). Use this instead of rows.find(...).
export function highestRoleByUser(rows: ReadonlyArray<{ user_id: string | null | undefined; role: string | null | undefined }> | null | undefined): Map<string, string> {
  const byUser = new Map<string, string>();
  for (const r of rows || []) {
    if (!r?.user_id || !r?.role) continue;
    const cur = byUser.get(r.user_id);
    if (!cur || highestRole([cur, r.role]) === r.role) byUser.set(r.user_id, r.role);
  }
  return byUser;
}
