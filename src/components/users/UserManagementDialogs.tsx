import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ImageCropDialog } from '@/components/ImageCropDialog';
import { EmployeeProfileDialog } from '@/components/users/EmployeeProfileDialog';
import { BulkActionsBar } from '@/components/users/BulkActionsBar';
import { BulkWageUpdateDialog } from '@/components/users/BulkWageUpdateDialog';
import { EditWageDialog } from '@/components/users/EditWageDialog';
import { getTodayInPST } from '@/utils/dateUtils';
import { useSalariedCount } from '@/hooks/useEmployeeSalary';
import { I9RequestDialog } from '@/components/users/I9RequestDialog';
import { Loader2, Camera, Copy, Trash2 } from 'lucide-react';
import { checkPassword, generateTempPassword, PASSWORD_MIN_LENGTH } from '@/utils/passwordPolicy';
import { type AppRole } from '@/hooks/useUserRole';

interface UserManagementDialogsProps {
  data: ReturnType<typeof import('@/hooks/useUserManagementData').useUserManagementData>;
  /** Duo open mode: the employee profile is docked in the right pane instead of a dialog. */
  duoDock?: boolean;
}

export const UserManagementDialogs = ({ data, duoDock = false }: UserManagementDialogsProps) => {
  const profileDialog = (
    <EmployeeProfileDialog
        dock={duoDock}
        open={duoDock ? true : data.isProfileDialogOpen}
        onOpenChange={data.setIsProfileDialogOpen}
        user={data.viewingUser}
        availableLocations={data.availableLocations}
        currentLocationId={data.currentLocation?.id}
        onUserUpdated={data.fetchUsers}
        onResetPassword={data.handleResetPassword}
        resettingPassword={data.resettingPassword}
        onSetTempPassword={(u) => { data.setTempPasswordUser(u); data.setTempPassword(''); data.setIsTempPasswordDialogOpen(true); }}
        onOpenWageDialog={(u) => { data.setEditingWageUser(u); data.setNewWage(u.hourly_wage?.toString() || '15.00'); data.setIsWageDialogOpen(true); }}
        onOpenWageHistory={(userId) => { data.setViewingWageHistory(userId); data.setIsWageHistoryDialogOpen(true); }}
        onResendInvite={data.handleOpenResendDialog}
      />
  );

  return (
    <>
      {/* Invite Dialog */}
      <Dialog open={data.inviteDialogOpen} onOpenChange={data.setInviteDialogOpen}>
        <AppDialogContent>
          <AppDialogHeader>
            <DialogTitle>Invite New User</DialogTitle>
            <DialogDescription>Send an invitation to a new user to join the platform</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Profile Photo (Optional)</Label>
              <div className="flex flex-col items-center gap-4">
                <Avatar className="h-20 w-20">
                  <AvatarImage src={data.inviteProfilePhoto || undefined} />
                  <AvatarFallback><Camera className="h-6 w-6 text-muted-foreground" /></AvatarFallback>
                </Avatar>
                <input ref={data.photoInputRef} type="file" accept="image/*" onChange={data.handlePhotoUpload} className="hidden" />
                <Button type="button" variant="outline" onClick={() => data.photoInputRef.current?.click()} disabled={data.uploadingPhoto} size="sm">
                  <Camera className="mr-2 h-4 w-4" />
                  {data.inviteProfilePhoto ? 'Change Photo' : 'Add Photo'}
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" value={data.inviteEmail} onChange={(e) => { data.setInviteEmail(e.target.value); data.setInviteTypoSuggestion(null); }} placeholder="user@example.com" />
              {data.inviteTypoSuggestion && (
                <TypoWarning suggestion={data.inviteTypoSuggestion} disabled={data.inviting}
                  onUseSuggestion={() => { data.setInviteEmail(data.inviteTypoSuggestion!); data.setInviteTypoSuggestion(null); }}
                  onSendAnyway={() => data.handleInviteUser({ allowTypoDomain: true })} />
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-name">Full Name</Label>
              <Input id="invite-name" value={data.inviteFullName} onChange={(e) => data.setInviteFullName(e.target.value)} placeholder="John Doe" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Role</Label>
              <Select value={data.inviteRole} onValueChange={(value: AppRole) => data.setInviteRole(value)}>
                <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="team_member">Team Member</SelectItem>
                  <SelectItem value="shift_manager_in_training">Shift Manager in Training</SelectItem>
                  <SelectItem value="scheduling_manager">Scheduling Manager</SelectItem>
                        <SelectItem value="shift_manager">Shift Manager</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="org_admin">Org Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-wage">Hourly Wage ($) <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <Input id="invite-wage" type="number" inputMode="decimal" min="0" step="0.01" value={data.inviteWage} onChange={(e) => data.setInviteWage(e.target.value)} placeholder="e.g. 16.50" />
              <p className="text-xs text-muted-foreground">Leave blank if you don't know yet. It will show as "wage missing" until someone sets it.</p>
            </div>
          </div>
          </AppDialogBody>
          <AppDialogFooter className="sm:flex-col">
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => data.setInviteDialogOpen(false)}>Cancel</Button>
            <Button className="flex-1" onClick={() => data.handleInviteUser()} disabled={data.inviting}>
              {data.inviting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Inviting...</> : 'Send Invitation'}
            </Button>
          </div>
          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Employee Profile Dialog (Duo open: docked) */}
      {duoDock ? (data.viewingUser && <aside className="duo-tasks-dock duo-users-dock">{profileDialog}</aside>) : profileDialog}

      {/* Resend Invite Dialog */}
      <Dialog open={data.isResendDialogOpen} onOpenChange={data.setIsResendDialogOpen}>
        <AppDialogContent>
          <AppDialogHeader>
            <DialogTitle>Re-invite User</DialogTitle>
            <DialogDescription>Send a new invitation to this user. You can optionally change their email address.</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="resend-email">Email Address</Label>
              <Input id="resend-email" type="email" value={data.newEmail} onChange={(e) => { data.setNewEmail(e.target.value); data.setResendTypoSuggestion(null); data.setConfirmEmailChangeOpen(false); }} placeholder="user@example.com" />
              {data.resendTypoSuggestion && (
                <TypoWarning suggestion={data.resendTypoSuggestion} disabled={data.resending}
                  onUseSuggestion={() => { data.setNewEmail(data.resendTypoSuggestion!); data.setResendTypoSuggestion(null); }}
                  onSendAnyway={() => { data.setResendTypoSuggestion(null); data.handleResendInvite({ allowTypoDomain: true }); }} />
              )}
              <p className="text-xs text-muted-foreground">
                {data.newEmail !== data.resendUser?.email ? "A new invitation will be sent to this email address" : "The invitation will be resent to the current email"}
              </p>
            </div>
          </div>
          </AppDialogBody>
          <AppDialogFooter>
            <Button variant="outline" onClick={() => data.setIsResendDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => data.handleResendInvite()} disabled={data.resending}>
              {data.resending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send Invitation'}
            </Button>
          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Confirm login email change */}
      <AlertDialog open={data.confirmEmailChangeOpen} onOpenChange={data.setConfirmEmailChangeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change their login email?</AlertDialogTitle>
            <AlertDialogDescription>
              This will change their login from {data.resendUser?.email} to {data.newEmail.trim().toLowerCase()}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={data.resending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={data.resending} onClick={(e) => { e.preventDefault(); data.handleResendInvite({ allowTypoDomain: true, emailChangeConfirmed: true }); }}>
              Change and send
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Password Reset Dialog */}
      <Dialog open={data.isResetPasswordDialogOpen} onOpenChange={data.setIsResetPasswordDialogOpen}>
        <AppDialogContent className="max-w-2xl">
          <AppDialogHeader>
            <DialogTitle>Password Reset Link for {data.resetPasswordUserName}</DialogTitle>
            <DialogDescription>Share this link with the user so they can reset their password. The link expires after use.</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex-1 p-3 bg-muted rounded-md border font-mono text-xs break-all">{data.resetPasswordLink}</div>
              <Button variant="outline" size="icon" onClick={data.copyResetLink}><Copy className="h-4 w-4" /></Button>
            </div>
            <p className="text-sm text-muted-foreground">Send this link to the user via your preferred method. They can use it to set a new password.</p>
          </div>
          </AppDialogBody>
          <AppDialogFooter><Button onClick={() => data.setIsResetPasswordDialogOpen(false)}>Close</Button></AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Invite Link Dialog */}
      <Dialog open={data.isInviteLinkDialogOpen} onOpenChange={data.setIsInviteLinkDialogOpen}>
        <AppDialogContent className="max-w-2xl">
          <AppDialogHeader>
            <DialogTitle>User Invited Successfully</DialogTitle>
            <DialogDescription>Share this link with the new team member so they can set up their password and access the app.</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex-1 p-3 bg-muted rounded-md border font-mono text-xs break-all">{data.inviteResetLink}</div>
              <Button variant="outline" size="icon" onClick={data.copyInviteLink}><Copy className="h-4 w-4" /></Button>
            </div>
            <p className="text-sm text-muted-foreground">Send this link via text, email, or any method you prefer. The link allows them to set their password.</p>
          </div>
          </AppDialogBody>
          <AppDialogFooter><Button onClick={() => data.setIsInviteLinkDialogOpen(false)}>Done</Button></AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Edit Wage Dialog (Hourly / Salary) */}
      <EditWageDialog
        open={data.isWageDialogOpen}
        onOpenChange={data.setIsWageDialogOpen}
        user={data.editingWageUser}
        today={getTodayInPST()}
        locations={data.availableLocations}
        defaultLocationId={data.currentLocation?.id}
        hourly={{
          wage: data.newWage, setWage: data.setNewWage,
          effectiveDate: data.wageEffectiveDate, setEffectiveDate: data.setWageEffectiveDate,
          notes: data.wageNotes, setNotes: data.setWageNotes,
          onSave: data.handleUpdateWage,
        }}
        onCancel={() => { data.setIsWageDialogOpen(false); data.setEditingWageUser(null); data.setNewWage(''); data.setWageNotes(''); }}
        onSaved={() => { data.setEditingWageUser(null); data.fetchUsers(); }}
      />

      {/* Wage History Dialog */}
      <Dialog open={data.isWageHistoryDialogOpen} onOpenChange={(open) => { data.setIsWageHistoryDialogOpen(open); if (!open) { data.setViewingWageHistory(null); } }}>
        <AppDialogContent className="max-w-2xl">
          <AppDialogHeader>
            <DialogTitle>Wage History</DialogTitle>
            <DialogDescription>View all wage changes for this employee</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4 py-4">
            {data.wageHistory.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">No wage history found</p>
            ) : (
              <div className="space-y-3">
                {data.wageHistory.map((entry: any) => (
                  <div key={entry.id} className="p-3 border rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-lg font-semibold">${parseFloat(entry.hourly_wage).toFixed(2)}</span>
                          <span className="text-sm text-muted-foreground">/hour</span>
                        </div>
                        <p className="text-sm text-muted-foreground">Effective: {new Date(entry.effective_date).toLocaleDateString()}</p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => data.handleDeleteWageHistory(entry.id)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                    {entry.notes && (
                      <div className="pt-2 border-t">
                        <p className="text-xs text-muted-foreground mb-1">Internal Notes:</p>
                        <p className="text-sm">{entry.notes}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          </AppDialogBody>
          <AppDialogFooter><Button onClick={() => data.setIsWageHistoryDialogOpen(false)}>Close</Button></AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Image Crop Dialog */}
      <ImageCropDialog open={data.cropDialogOpen} onOpenChange={data.setCropDialogOpen} imageSrc={data.tempImageSrc} onCropComplete={data.handleCropComplete} />

      {/* Bulk Actions Bar - Admin only */}
      {data.isAdmin && (
        <BulkActionsBar
          selectedCount={data.selectedUsers.size}
          onDeactivate={() => data.setIsBulkDeactivateOpen(true)}
          onWageUpdate={() => data.setIsBulkWageOpen(true)}
          onRequestI9={() => data.setIsBulkI9Open(true)}
          onForceUpdate={data.handleBulkForceUpdate}
          onClearSelection={() => { data.setSelectedUsers(new Set()); data.setBulkMode(false); }}
          isUpdating={data.bulkUpdating}
        />
      )}

      {/* Bulk Deactivate Confirmation */}
      <AlertDialog open={data.isBulkDeactivateOpen} onOpenChange={data.setIsBulkDeactivateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bulk Deactivate Users</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to deactivate {data.selectedUsers.size} user(s)? They will no longer be able to access the system.</AlertDialogDescription>
            <BulkSalaryNote userIds={[...data.selectedUsers]} enabled={data.isBulkDeactivateOpen} />
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={data.handleBulkDeactivate} disabled={data.bulkUpdating}>{data.bulkUpdating ? 'Deactivating...' : 'Deactivate'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Wage Update Dialog */}
      <BulkWageUpdateDialog open={data.isBulkWageOpen} onOpenChange={data.setIsBulkWageOpen} selectedCount={data.selectedUsers.size} onConfirm={data.handleBulkWageUpdate} updating={data.bulkUpdating} />

      {/* Set Temporary Password Dialog */}
      <Dialog open={data.isTempPasswordDialogOpen} onOpenChange={(open) => { data.setIsTempPasswordDialogOpen(open); if (!open) { data.setTempPassword(''); data.setTempPasswordUser(null); } }}>
        <AppDialogContent>
          <AppDialogHeader>
            <DialogTitle>Set Temporary Password</DialogTitle>
            <DialogDescription>Set a temporary password for {data.tempPasswordUser?.full_name || data.tempPasswordUser?.email}. They can change it after logging in.</DialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="temp-password">Temporary Password</Label>
                <Button size="xs"
                  type="button"
                  variant="ghost"
                  className="px-2 text-xs"
                  onClick={() => data.setTempPassword(generateTempPassword())}
                >
                  Generate
                </Button>
              </div>
              <Input id="temp-password" type="text" value={data.tempPassword} onChange={(e) => data.setTempPassword(e.target.value)} placeholder="Enter temporary password" minLength={PASSWORD_MIN_LENGTH} />
              <ul className="space-y-1 pt-1">
                {checkPassword(data.tempPassword).rules.map((rule) => (
                  <li
                    key={rule.label}
                    className={`text-xs flex items-center gap-1.5 ${rule.met ? 'text-emerald-600' : 'text-muted-foreground'}`}
                  >
                    <span aria-hidden="true">{rule.met ? '✓' : '•'}</span>
                    {rule.label}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Share this password with the employee so they can log in.</p>
            </div>
            {data.tempPasswordError && (
              <p role="alert" data-testid="temp-password-error" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                Couldn't set password: {data.tempPasswordError}
              </p>
            )}
          </div>
          </AppDialogBody>
          <AppDialogFooter>
            <Button variant="outline" onClick={() => data.setIsTempPasswordDialogOpen(false)}>Cancel</Button>
            <Button onClick={data.handleSetTempPassword} disabled={data.settingTempPassword || !checkPassword(data.tempPassword).valid}>
              {data.settingTempPassword ? 'Setting...' : 'Set Password'}
            </Button>

          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Bulk I9 Request */}
      <I9RequestDialog
        open={data.isBulkI9Open}
        onOpenChange={data.setIsBulkI9Open}
        employees={Array.from(data.selectedUsers).map(id => {
          const u = data.users.find((usr: any) => usr.id === id);
          return { id, full_name: u?.full_name || u?.email || 'Unknown' };
        })}
      />
    </>
  );
};

const TypoWarning = ({ suggestion, disabled, onUseSuggestion, onSendAnyway }: {
  suggestion: string; disabled?: boolean; onUseSuggestion: () => void; onSendAnyway: () => void;
}) => (
  <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm space-y-2">
    <p>Did you mean <strong>{suggestion}</strong>?</p>
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={onUseSuggestion} disabled={disabled}>Use {suggestion}</Button>
      <Button size="sm" variant="ghost" onClick={onSendAnyway} disabled={disabled}>Send anyway</Button>
    </div>
  </div>
);

/** Bulk deactivate: salaried people's salary ends after today (server trigger); past days keep what was booked. */
function BulkSalaryNote({ userIds, enabled }: { userIds: string[]; enabled: boolean }) {
  const { data: n = 0 } = useSalariedCount(userIds, getTodayInPST(), enabled);
  if (n === 0) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="bulk-salary-note">
      {n === 1 ? '1 of them is' : `${n} of them are`} on salary. Their salary ends after today; days already posted keep what was booked.
    </p>
  );
}
