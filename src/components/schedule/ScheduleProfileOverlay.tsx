import { useQueryClient } from "@tanstack/react-query";
import { EmployeeProfileDialog } from "@/components/users/EmployeeProfileDialog";
import type { Profile as ScheduleProfile } from "@/hooks/useScheduleData";
import type { AppRole } from "@/hooks/useUserRole";

/**
 * The existing /users employee profile dialog, shown as an overlay on the schedule page.
 * The dialog component is reused as-is (not edited). Its data comes from the schedule's
 * existing profile query (extra safe columns added there), so no extra users-list query runs.
 *
 * The Admin-tab actions (Re-invite, Reset Password, Set Temp Password) and the wage Edit /
 * History buttons open follow-up dialogs that live on the /users page only. Here they are
 * no-ops; the profile dialog closes itself before calling them.
 */
export function ScheduleProfileOverlay({
  profile,
  currentLocationId,
  onClose,
}: {
  profile: ScheduleProfile | null;
  currentLocationId?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  if (!profile) return null;

  const refreshSchedule = () => {
    // Schedule rows read profiles from the stable query; the week query holds shifts.
    queryClient.invalidateQueries({ queryKey: ["schedule-stable"] });
    queryClient.invalidateQueries({ queryKey: ["schedule"] });
    queryClient.invalidateQueries({ queryKey: ["user-management-users"] });
  };

  return (
    <EmployeeProfileDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      user={{
        ...profile,
        email: profile.email ?? "",
        full_name: profile.full_name ?? null,
        phone_number: profile.phone_number ?? null,
        birthday: profile.birthday ?? null,
        employee_pin: null,
        created_at: profile.created_at ?? "",
        is_active: profile.is_active ?? true,
        appears_on_schedule: profile.appears_on_schedule ?? true,
        first_login_at: profile.first_login_at ?? null,
        role: profile.role as AppRole | undefined,
      }}
      availableLocations={[]}
      currentLocationId={currentLocationId}
      onUserUpdated={refreshSchedule}
      onResetPassword={() => {}}
      onSetTempPassword={() => {}}
      onOpenWageDialog={() => {}}
      onOpenWageHistory={() => {}}
      onResendInvite={() => {}}
    />
  );
}
