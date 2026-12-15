import { useState, useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Shield, User, Bell, Info } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useUserRole } from '@/hooks/useUserRole';
import { isLogbookNotificationType } from '@/lib/logbookNotificationTypes';

type AppRole = 'super_admin' | 'brand_admin' | 'org_admin' | 'admin' | 'manager' | 'shift_manager' | 'shift_manager_in_training' | 'scheduling_manager' | 'team_member';
type DbRole = AppRole | 'fbc' | 'general_manager';

type RolePermission = {
  id: string;
  role: DbRole;
  permission_key: string;
  permission_label: string;
  enabled: boolean;
};

type NotificationSetting = {
  id: string;
  role: AppRole;
  notification_type: string;
  notification_label: string;
  enabled: boolean;
};

interface RoleManagementSectionProps {
  organizationId?: string;
}

export function RoleManagementSection({ organizationId }: RoleManagementSectionProps) {
  
  const [permissions, setPermissions] = useState<RolePermission[]>([]);
  const [notifications, setNotifications] = useState<NotificationSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRole, setSelectedRole] = useState<AppRole>('org_admin');
  const [savingId, setSavingId] = useState<string | null>(null);
  // Off-the-clock mode (DND), per role. No row = off. Only org admins / super admins can change it (RLS enforces).
  const { isOrgAdmin } = useUserRole();
  const [dndRoles, setDndRoles] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchData();
  }, [organizationId]);

  const fetchData = async () => {
    if (!organizationId) {
      setPermissions([]);
      setNotifications([]);
      setLoading(false);
      return;
    }
    try {
      const [permRes, notifRes] = await Promise.all([
        supabase
          .from('role_permissions')
          .select('*')
          .eq('organization_id', organizationId)
          .order('role', { ascending: true })
          .order('permission_label', { ascending: true }),
        supabase
          .from('role_notification_settings')
          .select('*')
          .eq('organization_id', organizationId)
          .order('role')
          .order('notification_type')
      ]);

      if (permRes.error) throw permRes.error;
      if (notifRes.error) throw notifRes.error;

      const { data: dndRows } = await (supabase as any)
        .from('role_dnd_settings').select('role, enabled').eq('organization_id', organizationId);
      setDndRoles(Object.fromEntries((dndRows || []).map((r: any) => [r.role, !!r.enabled])));
      setPermissions((permRes.data || []) as RolePermission[]);
      setNotifications((notifRes.data || []) as NotificationSetting[]);
    } catch (error: any) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load role settings');
    } finally {
      setLoading(false);
    }
  };

  const handlePermissionToggle = async (permissionId: string, currentEnabled: boolean) => {
    if (!organizationId) return;
    setSavingId(permissionId);
    try {
      const { error } = await supabase
        .from('role_permissions')
        .update({ enabled: !currentEnabled })
        .eq('id', permissionId)
        .eq('organization_id', organizationId);

      if (error) throw error;

      setPermissions(prev => prev.map(p => 
        p.id === permissionId ? { ...p, enabled: !currentEnabled } : p
      ));
      toast.success('Permission updated');
    } catch (error: any) {
      console.error('Error updating permission:', error);
      toast.error('Failed to update permission');
    } finally {
      setSavingId(null);
    }
  };

  const handleNotificationToggle = async (settingId: string, currentEnabled: boolean) => {
    if (!organizationId) return;
    setSavingId(settingId);
    try {
      const { error } = await supabase
        .from('role_notification_settings')
        .update({ enabled: !currentEnabled })
        .eq('id', settingId)
        .eq('organization_id', organizationId);

      if (error) throw error;

      setNotifications(prev => prev.map(n => 
        n.id === settingId ? { ...n, enabled: !currentEnabled } : n
      ));
      toast.success('Notification setting updated');
    } catch (error: any) {
      console.error('Error updating notification:', error);
      toast.error('Failed to update notification setting');
    } finally {
      setSavingId(null);
    }
  };

  const handleDndToggle = async (role: string, next: boolean) => {
    if (!organizationId) return;
    setSavingId(`dnd:${role}`);
    try {
      const { error } = await (supabase as any)
        .from('role_dnd_settings')
        .upsert({ organization_id: organizationId, role, enabled: next }, { onConflict: 'organization_id,role' });
      if (error) throw error;
      setDndRoles(prev => ({ ...prev, [role]: next }));
      toast.success(next ? 'Do not disturb is on for this role' : 'Do not disturb is off for this role');
    } catch (error: any) {
      console.error('Error updating do-not-disturb:', error);
      toast.error('Failed to update do not disturb');
    } finally {
      setSavingId(null);
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'super_admin': return 'Super Admin';
      case 'brand_admin': return 'Brand Admin';
      case 'org_admin': return 'Org Admin';
      case 'admin': return 'Admin (Location)';
      case 'manager': return 'Manager';
      case 'shift_manager': return 'Shift Manager';
      case 'shift_manager_in_training': return 'Shift Manager in Training';
      case 'scheduling_manager': return 'Scheduling Manager';
      default: return 'Team Member';
    }
  };

  // Roles that can have their dashboard configured by org admin

  const rolePermissions = permissions.filter((p) => p.role === selectedRole);
  const roleNotifications = notifications.filter((n) => n.role === selectedRole);
  const logbookNotifications = roleNotifications.filter((n) => isLogbookNotificationType(n.notification_type));
  const generalNotifications = roleNotifications.filter((n) => !isLogbookNotificationType(n.notification_type));

  if (loading) {
    return (
      <p className="text-muted-foreground text-sm py-2">Loading...</p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Role selector buttons */}
      <div className="flex flex-wrap gap-2">
        {(['org_admin', 'admin', 'manager', 'shift_manager', 'shift_manager_in_training', 'team_member'] as AppRole[]).map((r) => (
          <Button
            key={r}
            variant={selectedRole === r ? 'default' : 'outline'}
            size="sm"
            onClick={() => setSelectedRole(r)}
          >
            {r === 'admin' ? 'Admin' : getRoleLabel(r)}
          </Button>
        ))}
      </div>

      {/* Two column layout for Permissions and Notifications */}
      <div className="grid grid-cols-1 gap-4">
        {/* Permissions Column */}
        <div className="border rounded-lg p-4 bg-muted/50">
          <h4 className="font-semibold mb-3 flex items-center gap-2">
            <User className="h-4 w-4" />
            {getRoleLabel(selectedRole)} Permissions
          </h4>
          <div className="space-y-3">
            {rolePermissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No permissions configured</p>
            ) : (
              rolePermissions.map((permission) => (
                <div key={permission.id} className="flex items-center gap-3">
                  <Switch variant="compact"
                    id={permission.id}
                    checked={permission.enabled}
                    disabled={savingId === permission.id}
                    onCheckedChange={() =>
                      handlePermissionToggle(permission.id, permission.enabled)
                    }
                  />
                  <label
                    htmlFor={permission.id}
                    className={`text-sm cursor-pointer ${
                      permission.enabled ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {permission.permission_label}
                  </label>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Off-the-clock mode: owner roles are never held, so no toggle for them */}
        {selectedRole !== 'org_admin' && selectedRole !== 'super_admin' && (
          <div className="border rounded-lg p-4 bg-muted/50" data-testid="dnd-role-card">
            <div className="flex items-center justify-between gap-3">
              <h4 className="font-semibold flex items-center gap-2">
                <Shield className="h-4 w-4" />
                Do not disturb when off the clock
              </h4>
              <Switch variant="compact"
                checked={!!dndRoles[selectedRole]}
                disabled={!isOrgAdmin || savingId === `dnd:${selectedRole}`}
                onCheckedChange={(v) => handleDndToggle(selectedRole, v)}
                aria-label={`Do not disturb for ${getRoleLabel(selectedRole)}`}
              />
            </div>
            <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-background border px-2 py-0.5 text-xs text-muted-foreground">
              <Info className="h-3 w-3" />
              Holds alerts that ask for action when this role isn't clocked in
            </p>
            {!isOrgAdmin && <p className="mt-2 text-xs text-muted-foreground">Only your organization's owner can change this.</p>}
          </div>
        )}

        {/* Notifications Column */}
        <div className="border rounded-lg p-4 bg-muted/50">
          <h4 className="font-semibold mb-3 flex items-center gap-2">
            <Bell className="h-4 w-4" />
            {getRoleLabel(selectedRole)} Notifications
          </h4>
          <div className="space-y-3">
            {roleNotifications.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notification settings configured</p>
            ) : (
              <>
                {generalNotifications.map((notification) => (
                  <div key={notification.id} className="flex items-center gap-3">
                    <Switch variant="compact"
                      id={notification.id}
                      checked={notification.enabled}
                      disabled={savingId === notification.id}
                      onCheckedChange={() =>
                        handleNotificationToggle(notification.id, notification.enabled)
                      }
                    />
                    <label
                      htmlFor={notification.id}
                      className={`text-sm cursor-pointer ${
                        notification.enabled ? 'text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {notification.notification_label}
                    </label>
                  </div>
                ))}

                {logbookNotifications.length > 0 && (
                  <div className="pt-3 mt-1 border-t space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      LogBook entries
                    </p>
                    {logbookNotifications.map((notification) => (
                      <div key={notification.id} className="flex items-center gap-3">
                        <Switch variant="compact"
                          id={notification.id}
                          checked={notification.enabled}
                          disabled={savingId === notification.id}
                          onCheckedChange={() =>
                            handleNotificationToggle(notification.id, notification.enabled)
                          }
                        />
                        <label
                          htmlFor={notification.id}
                          className={`text-sm cursor-pointer ${
                            notification.enabled ? 'text-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          {notification.notification_label.replace(/^LogBook:\s*/, '')}
                        </label>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

