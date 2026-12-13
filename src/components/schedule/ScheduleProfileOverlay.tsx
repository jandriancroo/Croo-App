import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserManagementDialogs } from "@/components/users/UserManagementDialogs";
import { useUserRole, type AppRole } from "@/hooks/useUserRole";
import { useUserManagementData } from "@/hooks/useUserManagementData";
import type { UserProfile } from "@/hooks/useUserManagementData";
import { supabase } from "@/integrations/supabase/client";
import { PROFILE_SAFE_COLUMNS } from "@/lib/profileColumns";
import { getTodayInPST } from "@/utils/dateUtils";
import type { Profile as ScheduleProfile } from "@/hooks/useScheduleData";
import { fetchScheduleWages } from "@/lib/scheduleWageVisibility";

/**
 * The existing /users employee profile dialog, shown as an overlay on the schedule page.
 *
 * - The profile row for the one person is fetched here when the overlay opens, with the same
 *   select /users uses (PROFILE_SAFE_COLUMNS) plus the same role / YTD hours / wage lookups,
 *   scoped to that one id. The schedule roster queries do not carry contact columns.
 * - Only viewers who can open /users (manager/admin and up) fetch or see it.
 * - The Admin-tab actions and wage Edit / History are wired to the real /users sub-dialogs by
 *   importing UserManagementDialogs (the component /users renders them from), not copying it.
 *   UserManagementDialogs needs the useUserManagementData state, so that hook is mounted here,
 *   and only while the overlay is open for a permitted viewer (it redirects non-managers).
 *   EmployeeProfileDialog only reads one extra flag: wage_hidden (wage ladder, 0144) hides the wage, Edit and History
 *   for a person this viewer may not see; it never shows a placeholder $15.
 */
export function ScheduleProfileOverlay({
  profile,
  onClose,
}: {
  profile: ScheduleProfile | null;
  currentLocationId?: string;
  onClose: () => void;
}) {
  const { isAdmin, isManager } = useUserRole();
  const canOpenProfile = isAdmin || isManager;
  if (!profile || !canOpenProfile) return null;
  return <UsersDialogsHost userId={profile.id} onClose={onClose} />;
}

/** Same select /users uses for profiles, for one id, plus the same per-user lookups. */
async function fetchOneUserProfile(userId: string): Promise<UserProfile | null> {
  const year = new Date().getFullYear();
  const [profileResult, rolesResult, availabilityResult, wageResult, certResult] = await Promise.all([
    supabase.from("profiles").select(PROFILE_SAFE_COLUMNS).eq("id", userId).is("deleted_at", null).maybeSingle(),
    supabase.from("user_roles").select("user_id, role").eq("user_id", userId),
    supabase
      .from("availability_requests")
      .select("user_id, request_type, hours_requested, status")
      .eq("user_id", userId)
      .eq("status", "approved")
      .gte("start_date", `${year}-01-01`)
      .lte("start_date", `${year}-12-31`),
    fetchScheduleWages([userId], null, "full", getTodayInPST()),
    supabase
      .from("certifications")
      .select("user_id, status, expiration_date")
      .eq("user_id", userId)
      .eq("status", "approved")
      .gte("expiration_date", getTodayInPST()),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (!profileResult.data) return null;

  const row = profileResult.data as unknown as Record<string, unknown> & { first_login_at?: string | null };
  const hours = (availabilityResult.data || []).reduce(
    (acc, req: { request_type: string; hours_requested: number }) => {
      if (req.request_type === "paid") acc.paid += req.hours_requested;
      else acc.unpaid += req.hours_requested;
      return acc;
    },
    { paid: 0, unpaid: 0 },
  );
  const wage = wageResult.get(userId);
  const role = (rolesResult.data || [])[0]?.role as AppRole | undefined;

  const user: UserProfile = {
    ...(row as unknown as UserProfile),
    employee_pin: null,
    role: role || "team_member",
    paid_hours: hours.paid,
    unpaid_hours: hours.unpaid,
    hourly_wage: wage && !wage.visible ? undefined : (wage?.wage ?? 15.0),
    wage_hidden: !!wage && !wage.visible,
    has_certification: (certResult.data || []).length > 0,
  };

  if (!row.first_login_at) {
    const { data: delivery } = await supabase.rpc("get_invite_delivery_status", { _user_ids: [userId] });
    if (((delivery || []) as Array<{ status: string }>).some((d) => d.status === "bounced" || d.status === "complained")) {
      user.invite_bounced = true;
    }
  }
  return user;
}

function UsersDialogsHost({ userId, onClose }: { userId: string; onClose: () => void }) {
  const data = useUserManagementData();
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState(false);

  const { data: person, isError, isFetched } = useQuery({
    queryKey: ["schedule-profile-overlay", userId],
    queryFn: () => fetchOneUserProfile(userId),
  });

  // Hand the one-person row to the /users dialogs, which own the profile dialog and its sub-dialogs.
  useEffect(() => {
    if (opened || !person) return;
    data.setViewingUser(person);
    data.setIsProfileDialogOpen(true);
    setOpened(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person, opened]);

  // Nothing to show (error, or the row is not visible to this viewer): return to the schedule.
  useEffect(() => {
    if (isError || (isFetched && !person)) onClose();
  }, [isError, isFetched, person, onClose]);

  const anySubDialogOpen =
    data.isResendDialogOpen ||
    data.confirmEmailChangeOpen ||
    data.isResetPasswordDialogOpen ||
    data.isInviteLinkDialogOpen ||
    data.isWageDialogOpen ||
    data.isWageHistoryDialogOpen ||
    data.isTempPasswordDialogOpen ||
    // Reset Password closes the profile, then fetches the link before opening its dialog.
    data.resettingPassword;

  // The profile closed. Admin-tab actions close it first and then open their sub-dialog, so
  // only close the overlay once no sub-dialog is open either.
  useEffect(() => {
    if (opened && !data.isProfileDialogOpen && !anySubDialogOpen) onClose();
  }, [opened, data.isProfileDialogOpen, anySubDialogOpen, onClose]);

  // Keep the schedule rows in sync after edits made in the profile or a sub-dialog.
  const refreshSchedule = async () => {
    queryClient.invalidateQueries({ queryKey: ["schedule-stable"] });
    queryClient.invalidateQueries({ queryKey: ["schedule"] });
    data.fetchUsers();
    queryClient.invalidateQueries({ queryKey: ["schedule-profile-overlay", userId] });
  };

  // Object.create keeps every hook field readable (a spread would drop getters / proxy values).
  const wrapped: typeof data = Object.assign(Object.create(data), { fetchUsers: refreshSchedule });

  return <UserManagementDialogs data={wrapped} />;
}

