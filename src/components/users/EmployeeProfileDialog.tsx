import { useState, useEffect, useRef, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { setUserRole } from '../../../supabase/functions/_shared/userRoleWrite';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { ImageCropDialog } from '@/components/ImageCropDialog';
import { ToastLinkField } from '@/components/users/ToastLinkField';
import { EmployeeRecordsSection } from '@/components/users/EmployeeRecordsSection';
import { EmployeeNewPinField } from '@/components/users/EmployeeNewPinField';
import { I9DocumentsSection } from '@/components/users/I9DocumentsSection';
import { I9RequestDialog } from '@/components/users/I9RequestDialog';
import { useToast } from '@/hooks/use-toast';
import { getUserStatusDisplay } from '@/hooks/useUserManagementData';
import { useAuth } from '@/lib/auth';
import { useUserRole, type AppRole } from '@/hooks/useUserRole';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { GENDER_UNSET, PROFILE_GENDER_OPTIONS, normalizeProfileGender, type ProfileGender } from '@/lib/profileGender';
import { allInScopeChecked, checkAllInScope, crossScopeWarning, crossScopeWarningText, diffAssignments, groupLocationsByBrandOrg, mirrorFlagUpdate, spansMultipleGroups, type CrossScopeWarning, type LocationAssignment } from '@/lib/locationAccess';
import { ChevronDown as AccessChevron } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { getTodayInPST } from '@/utils/dateUtils';
import { useEmployeeSalary } from '@/hooks/useEmployeeSalary';
import { salaryRpc } from '@/lib/salaryRpc';
import { toRpcSplits } from '@/lib/salarySplit';
import { shiftDate } from '@/lib/salaryLabor';
import { SalaryStoreChangeDialog, type SalaryStoreDecision } from './SalaryStoreChangeDialog';
import { SalaryDeactivateDialog } from './SalaryDeactivateDialog';
import { DateTime } from 'luxon';
import { useOriginalShiftStats, type OriginalShiftOutcome } from '@/hooks/useOriginalShiftStats';
import {
  Camera,
  CalendarIcon,
  Loader2,
  Key,
  FileText,
  Trash2,
  User,
  UserCog,
  Shield,
  Phone,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PermanentDeleteEmployeeDialog from './PermanentDeleteEmployeeDialog';
import { canPermanentlyDelete } from '@/lib/permanentDelete';

interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  profile_photo_url: string | null;
  phone_number: string | null;
  birthday: string | null;
  employee_pin: string | null;
  created_at: string;
  is_active: boolean;
  appears_on_schedule: boolean;
  first_login_at: string | null;
  invite_bounced?: boolean;
  role?: AppRole;
  paid_hours?: number;
  unpaid_hours?: number;
  hourly_wage?: number;
  /** Wage ladder (0144): this viewer may not see this person's pay (no wage, no Edit / History). */
  wage_hidden?: boolean;
}

interface EmployeeProfileDialogProps {
  /** Duo open mode: render inline in the docked right pane. */
  dock?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserProfile | null;
  availableLocations: AccessLocation[];
  currentLocationId?: string;
  onUserUpdated: () => void;
  onResetPassword: (userId: string, userName: string) => void;
  /** True while a reset link is being made; the button stays disabled. */
  resettingPassword?: boolean;
  onSetTempPassword: (user: UserProfile) => void;
  onOpenWageDialog: (user: UserProfile) => void;
  onOpenWageHistory: (userId: string) => void;
  onResendInvite: (user: UserProfile) => void;
}

interface AccessLocation { id: string; name: string; organization_id?: string | null; org_name?: string | null; brand_id?: string | null; brand_name?: string | null }

const parseDateOnlyToLocalDate = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const RESERVED_MASTER_PIN = '0223';

const getRoleIcon = (role: AppRole) => {
  switch (role) {
    case 'super_admin':
    case 'brand_admin':
    case 'org_admin':
    case 'admin':
      return <Shield className="h-3 w-3" />;
    case 'manager':
    case 'shift_manager':
    case 'shift_manager_in_training':
      return <UserCog className="h-3 w-3" />;
    default:
      return <User className="h-3 w-3" />;
  }
};

const getRoleBadgeVariant = (role: AppRole): 'default' | 'secondary' | 'outline' | 'destructive' => {
  switch (role) {
    case 'super_admin':
      return 'destructive';
    case 'brand_admin':
    case 'org_admin':
    case 'admin':
      return 'default';
    case 'manager':
    case 'shift_manager':
    case 'shift_manager_in_training':
      return 'secondary';
    default:
      return 'outline';
  }
};

const getRoleDisplayName = (role: AppRole) => {
  const names: Record<AppRole, string> = {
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
  return names[role] || String(role).replace('_', ' ');
};

export function EmployeeProfileDialog({
  open,
  onOpenChange,
  user,
  availableLocations,
  currentLocationId,
  onUserUpdated,
  onResetPassword,
  resettingPassword = false,
  onSetTempPassword,
  onOpenWageDialog,
  onOpenWageHistory,
  onResendInvite,
  dock = false,
}: EmployeeProfileDialogProps) {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const { isAdmin, isManager, canManageAllLocations, isSuperAdmin, role: viewerRole } = useUserRole();
  // Super admins manage per-store access only; the stored All Locations flag is left as-is.
  const showAllLocations = canManageAllLocations && !isSuperAdmin;
  const [permDeleteOpen, setPermDeleteOpen] = useState(false);
  const queryClient = useQueryClient();
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [birthday, setBirthday] = useState<Date | undefined>();
  const [employeePin, setEmployeePin] = useState('');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(null);
  // Stores whose labor comes from Toast: Toast owns pay rates, so the wage is read-only here.
  const [wageFromToast, setWageFromToast] = useState(false);
  useEffect(() => {
    if (!currentLocationId) { setWageFromToast(false); return; }
    let cancelled = false;
    supabase.rpc('labor_source_for', { _location_id: currentLocationId }).then(({ data }) => {
      if (!cancelled) setWageFromToast(data === 'toast');
    });
    return () => { cancelled = true; };
  }, [currentLocationId]);
  const [role, setRole] = useState<AppRole>('team_member');
  const [appearsOnSchedule, setAppearsOnSchedule] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [userLocations, setUserLocations] = useState<string[]>([]);
  const [locationScheduleVisibility, setLocationScheduleVisibility] = useState<Record<string, boolean>>({});
  const [allLocationsEnabled, setAllLocationsEnabled] = useState(false);
  const loadedAccess = useRef<{ userId: string; assignments: LocationAssignment[]; flag: boolean } | null>(null);
  const [accessReady, setAccessReady] = useState(false);
  const [confirmNoStores, setConfirmNoStores] = useState(false);
  const [crossWarning, setCrossWarning] = useState<{ warning: CrossScopeWarning; confirmedNoStores: boolean } | null>(null);
  // Salary (RC-123 v2): store added / removed or deactivation while salaried -> ask the admin first.
  const salaryToday = getTodayInPST();
  const { data: salaryInfo, isLoading: salaryLoading } = useEmployeeSalary(user?.id, salaryToday, open);
  const activeSalary = salaryInfo?.current ?? null;
  const canManageSalary = viewerRole === 'admin' || viewerRole === 'org_admin'; // wage ladder rank >= 4; server re-checks
  const [salaryPrompt, setSalaryPrompt] = useState<{ added: string[]; removed: string[] } | null>(null);
  const salaryDecision = useRef<SalaryStoreDecision | null>(null);
  const [salaryBusy, setSalaryBusy] = useState(false);
  const [confirmSalaryDeactivate, setConfirmSalaryDeactivate] = useState(false);
  const [accessSearch, setAccessSearch] = useState('');
  const [accessExpanded, setAccessExpanded] = useState<Record<string, boolean>>({});
  const { data: scopeLocations = [], isLoading: scopeLoading } = useQuery({
    queryKey: ['employee-location-access-scope', currentUser?.id, currentLocationId],
    enabled: open && isAdmin && !!currentLocationId,
    queryFn: async () => {
      const { data: anchor, error: anchorError } = await supabase.from('locations')
        .select('organization_id').eq('id', currentLocationId).single();
      if (anchorError) throw anchorError;
      // Scope = the anchor store's company plus every company the viewer belongs to (never user_locations).
      const { data: memberships } = await supabase.from('organization_members')
        .select('organization_id').eq('user_id', currentUser?.id);
      const orgIds = [...new Set([anchor?.organization_id, ...(memberships || []).map((m: any) => m.organization_id)].filter(Boolean))];
      if (orgIds.length === 0) return [];
      const { data, error } = await supabase.from('locations')
        .select('id, name, organization_id, organizations(name, brand_id, brand_name, brands(name))')
        .in('organization_id', orgIds).eq('is_active', true).order('name');
      if (error) throw error;
      return (data || []).map((l: any) => ({
        id: l.id, name: l.name, organization_id: l.organization_id,
        org_name: l.organizations?.name || null, brand_id: l.organizations?.brand_id || null,
        brand_name: l.organizations?.brand_name || l.organizations?.brands?.name || null,
      })) as AccessLocation[];
    },
    staleTime: 5 * 60 * 1000,
  });
  // Keep every available row visible, adding any current-org stores not in the parent's list.
  const accessLocations: AccessLocation[] = [...new Map([...scopeLocations, ...availableLocations].map(location => [location.id, location])).values()];
  const allLocationsChecked = allLocationsEnabled && allInScopeChecked(userLocations, scopeLocations);


  // Notes state
  const [employeeNotes, setEmployeeNotes] = useState<any[]>([]);
  const [newNote, setNewNote] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  // UI state
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [tempImageSrc, setTempImageSrc] = useState('');
  const [hasChanges, setHasChanges] = useState(false);
  const [i9RequestOpen, setI9RequestOpen] = useState(false);
  // Layout-only state: tabs, the "Edit name" dialog and the inline phone edit.
  const [tab, setTab] = useState('work');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneSaving, setPhoneSaving] = useState(false);
  const phoneCancelled = useRef(false);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nickDraft, setNickDraft] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  // Optional gender (0139): lives only in the Edit name dialog. null draft = not set.
  // genderAvailable is false when the viewer may not see it or the RPC is not there yet
  // (migration not applied), and then the field is hidden and never written.
  const [gender, setGender] = useState<ProfileGender | null>(null);
  const [genderDraft, setGenderDraft] = useState<ProfileGender | null>(null);
  const [genderAvailable, setGenderAvailable] = useState(false);
  useEffect(() => {
    setTab('work'); setZoomOpen(false); setEditingPhone(false); setNameDialogOpen(false);
  }, [user?.id]);
  const openNameDialog = () => {
    setNameDraft(fullName); setNickDraft(nickname); setGenderDraft(gender); setNameDialogOpen(true);
    setGenderAvailable(false);
    if (user) void loadGender(user.id);
  };
  // Gender is read through the role-checked RPC only (not a profiles column select).
  const loadGender = async (userId: string) => {
    const { data, error } = await supabase.rpc('get_profile_gender', { _user_id: userId });
    if (userId !== user?.id) return;
    if (error) { setGenderAvailable(false); setGender(null); setGenderDraft(null); return; }
    const value = normalizeProfileGender(data);
    setGender(value);
    // Don't overwrite a choice the user already made while the read was in flight.
    setGenderDraft((draft) => (draft === gender ? value : draft));
    setGenderAvailable(true);
  };
  // Same profiles row update Save Changes uses for full_name/nickname (same RLS; the DB
  // name-normalize trigger still recases), limited to these two columns.
  const saveNameDialog = async () => {
    if (!user) return;
    const nextName = nameDraft.trim();
    if (!nextName) { toast({ title: 'Error', description: 'Name is required', variant: 'destructive' }); return; }
    const nextNick = nickDraft.trim() || null;
    setNameSaving(true);
    const { data, error } = await supabase.from('profiles').update({ full_name: nextName, nickname: nextNick })
      .eq('id', user.id).select('full_name, nickname').single();
    setNameSaving(false);
    if (error) { toast({ title: 'Error', description: error.message, variant: 'destructive' }); return; }
    setFullName((data as any)?.full_name ?? nextName);
    setNickname((data as any)?.nickname ?? nextNick ?? '');
    // Gender goes through its own RPC (same Save button). Only when it changed and is available,
    // so name/nickname saves never depend on the gender migration.
    if (genderAvailable && genderDraft !== gender) {
      const { error: genderError } = await supabase.rpc('set_profile_gender', { _user_id: user.id, _gender: genderDraft });
      if (genderError) {
        toast({ title: 'Name saved, gender not saved', description: genderError.message, variant: 'destructive' });
        onUserUpdated();
        return;
      }
      setGender(genderDraft);
    }
    setNameDialogOpen(false);
    toast({ title: 'Name saved' });
    onUserUpdated();
  };
  const startPhoneEdit = () => { phoneCancelled.current = false; setPhoneDraft(phoneNumber); setEditingPhone(true); };
  // Same profiles.phone_number write Save Changes uses (trimmed, blank clears); no new rules.
  const commitPhone = async () => {
    if (!user || phoneCancelled.current) return;
    const prev = phoneNumber;
    const next = phoneDraft.trim();
    setEditingPhone(false);
    if (next === prev.trim()) return;
    setPhoneNumber(next);
    setPhoneSaving(true);
    const { error } = await supabase.from('profiles').update({ phone_number: next || null }).eq('id', user.id);
    setPhoneSaving(false);
    if (error) { setPhoneNumber(prev); toast({ title: 'Error', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Phone saved' });
    onUserUpdated();
  };

  // Initialize form when user changes
  useEffect(() => {
    if (user && open) {
      setFullName(user.full_name || '');
      setNickname((user as any).nickname || '');
      setPhoneNumber(user.phone_number || '');
      setBirthday(user.birthday ? parseDateOnlyToLocalDate(user.birthday) : undefined);
      // Legacy 4-digit PIN is not readable from `profiles` — admin-only RPC.
      setEmployeePin('');
      supabase
        .rpc('admin_get_employee_pin', { _user_id: user.id })
        .then(({ data }) => setEmployeePin((data as string) || ''));
      setProfilePhotoUrl(user.profile_photo_url);
      setRole(user.role || 'team_member');
      setAppearsOnSchedule(user.appears_on_schedule);
      setIsActive(user.is_active);
      setHasChanges(false);
      setConfirmNoStores(false);
      setAccessReady(false);
      loadedAccess.current = null;

      // Fetch locations and notes
      fetchUserLocations(user.id);
      fetchEmployeeNotes(user.id);
    }
  }, [user, open]);

  const fetchUserLocations = async (userId: string) => {
    try {
      const [locResult, profileResult] = await Promise.all([
        supabase
          .from('user_locations')
          .select('location_id, show_on_schedule')
          .eq('user_id', userId),
        supabase
          .from('profiles')
          .select('all_locations_enabled')
          .eq('id', userId)
          .single()
      ]);

      if (locResult.error) throw locResult.error;
      if (profileResult.error) throw profileResult.error;
      loadedAccess.current = { userId, assignments: (locResult.data || []).map(row => ({ location_id: row.location_id, show_on_schedule: row.show_on_schedule !== false })), flag: profileResult.data?.all_locations_enabled === true };
      setAccessReady(true);
      setUserLocations(locResult.data?.map(ul => ul.location_id) || []);
      const visibilityMap: Record<string, boolean> = {};
      locResult.data?.forEach(ul => {
        visibilityMap[ul.location_id] = ul.show_on_schedule !== false;
      });
      setLocationScheduleVisibility(visibilityMap);
      setAllLocationsEnabled(profileResult.data?.all_locations_enabled || false);
    } catch (error) {
      console.error('Error fetching user locations:', error);
      setUserLocations([]);
      setAllLocationsEnabled(false);
    }
  };

  const fetchEmployeeNotes = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('employee_notes')
        .select(`*, creator:created_by(full_name)`)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setEmployeeNotes(data || []);
    } catch (error) {
      console.error('Error fetching employee notes:', error);
    }
  };

  const canEditUser = (userId: string) => {
    if (isAdmin) return true;
    return currentUser?.id === userId;
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast({ title: 'Error', description: 'Please select an image file', variant: 'destructive' });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({ title: 'Error', description: 'Image must be less than 5MB', variant: 'destructive' });
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setTempImageSrc(reader.result as string);
      setCropDialogOpen(true);
    };
    reader.readAsDataURL(file);
  };

  const handleCropComplete = async (croppedBlob: Blob) => {
    if (!user) return;

    try {
      setUploadingPhoto(true);
      const fileName = `${user.id}/${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('profile-photos')
        .upload(fileName, croppedBlob);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('profile-photos')
        .getPublicUrl(fileName);

      setProfilePhotoUrl(publicUrl);
      setHasChanges(true);
      toast({ title: 'Photo uploaded' });
    } catch (error: any) {
      toast({ title: 'Error', description: 'Failed to upload photo', variant: 'destructive' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRoleChange = async (newRole: AppRole) => {
    if (!user) return;

    try {
      // One safe write (update in place; throws if nothing saved). Was delete-all + insert with the delete unchecked.
      await setUserRole(supabase, user.id, newRole);

      setRole(newRole);
      toast({ title: 'Role updated' });
    } catch (error) {
      console.error('Error updating role:', error);
      toast({ title: 'Error', description: 'Failed to update role', variant: 'destructive' });
    }
  };

  const handleToggleStatus = async (confirmedSalary = false) => {
    if (!user) return;
    if (isActive && activeSalary && !confirmedSalary) { setConfirmSalaryDeactivate(true); return; }

    try {
      const { error } = await supabase.functions.invoke('user-service', {
        body: { action: 'toggle-status', userId: user.id, isActive: !isActive },
      });

      if (error) throw error;

      setIsActive(!isActive);
      toast({ title: `User ${!isActive ? 'activated' : 'deactivated'}` });
      queryClient.invalidateQueries({ queryKey: ['employee-salary'] });
      queryClient.invalidateQueries({ queryKey: ['salary-labor'] });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  const handleToggleScheduleVisibility = async () => {
    if (!user) return;

    try {
      const newValue = !appearsOnSchedule;

      if (!newValue) {
        const today = new Date().toISOString().split('T')[0];
        await supabase
          .from('scheduled_shifts')
          .delete()
          .eq('user_id', user.id)
          .gte('shift_date', today);
      }

      const { error } = await supabase
        .from('profiles')
        .update({ appears_on_schedule: newValue })
        .eq('id', user.id);

      if (error) throw error;

      setAppearsOnSchedule(newValue);
      toast({ title: newValue ? 'Visible on schedule' : 'Hidden from schedule' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  const handleAddNote = async () => {
    if (!user || !newNote.trim()) return;

    try {
      setAddingNote(true);
      const { error } = await supabase.from('employee_notes').insert({
        user_id: user.id,
        note: newNote.trim(),
        created_by: currentUser?.id,
      });

      if (error) throw error;

      setNewNote('');
      fetchEmployeeNotes(user.id);
      toast({ title: 'Note added' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setAddingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      const { error } = await supabase.from('employee_notes').delete().eq('id', noteId);
      if (error) throw error;
      setEmployeeNotes(employeeNotes.filter(n => n.id !== noteId));
      toast({ title: 'Note deleted' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  const handleSave = async (confirmedNoStores = false, confirmedCrossScope = false) => {
    if (!user || !fullName.trim()) {
      toast({ title: 'Error', description: 'Name is required', variant: 'destructive' });
      return;
    }

    if (employeePin.trim() === RESERVED_MASTER_PIN) {
      toast({ title: 'Error', description: 'This PIN is reserved', variant: 'destructive' });
      return;
    }

    if (!accessReady || loadedAccess.current?.userId !== user.id) {
      toast({ title: 'Error', description: 'Location Access has not loaded. Reopen the profile and try again.', variant: 'destructive' });
      return;
    }
    const assignments = userLocations.map(location_id => ({ location_id, show_on_schedule: locationScheduleVisibility[location_id] !== false }));
    const changes = diffAssignments(loadedAccess.current.assignments, assignments);
    if (isAdmin && assignments.length === 0 && !confirmedNoStores) {
      setConfirmNoStores(true);
      return;
    }
    if (isAdmin && !confirmedCrossScope) {
      const warning = crossScopeWarning({
        employeeName: fullName.trim() || user.full_name || 'This person',
        currentIds: loadedAccess.current.assignments.map(row => row.location_id),
        addedIds: changes.inserts.map(row => row.location_id),
        locationsById: new Map(accessLocations.map(location => [location.id, location])),
      });
      if (warning) { setCrossWarning({ warning, confirmedNoStores }); return; }
    }
    const decision = salaryDecision.current;
    salaryDecision.current = null;
    if (!decision) {
      if (salaryLoading) { toast({ title: 'One moment', description: 'Still loading pay details. Try Save again.' }); return; }
      const splitIds = activeSalary?.splits.map(s => s.location_id) ?? [];
      const added = changes.inserts.map(row => row.location_id);
      const removed = changes.deletes.map(row => row.location_id);
      if (activeSalary && (added.length > 0 || removed.some(id => splitIds.includes(id)))) {
        setSalaryPrompt({ added, removed });
        return;
      }
    }

    try {
      setSaving(true);

      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          nickname: nickname.trim() || null,
          profile_photo_url: profilePhotoUrl,
          phone_number: phoneNumber.trim() || null,
          birthday: birthday ? format(birthday, 'yyyy-MM-dd') : null,
          employee_pin: employeePin.trim() || null,
          ...mirrorFlagUpdate(showAllLocations && !scopeLoading && scopeLocations.length > 0, loadedAccess.current.flag, allLocationsChecked),
        })
        .eq('id', user.id);

      if (error) throw error;

      // Preserve unchanged rows (including chat membership, station and creation date).
      if (changes.inserts.length > 0) {
        const { error: insertError } = await supabase.from('user_locations')
          .insert(changes.inserts.map(row => ({ user_id: user.id, ...row })));
        if (insertError) throw insertError;
        loadedAccess.current.assignments.push(...changes.inserts);
      }
      for (const row of changes.updates) {
        const { error: updateError } = await supabase.from('user_locations')
          .update({ show_on_schedule: row.show_on_schedule })
          .eq('user_id', user.id).eq('location_id', row.location_id);
        if (updateError) throw updateError;
        loadedAccess.current.assignments = loadedAccess.current.assignments.map(previous => previous.location_id === row.location_id ? row : previous);
      }
      if (changes.deletes.length > 0) {
        const { error: deleteError } = await supabase.from('user_locations').delete()
          .eq('user_id', user.id).in('location_id', changes.deletes.map(row => row.location_id));
        if (deleteError) throw deleteError;
        loadedAccess.current.assignments = loadedAccess.current.assignments.filter(row => !changes.deletes.some(deleted => deleted.location_id === row.location_id));
      }

      if (decision && decision.kind !== 'keep' && activeSalary) {
        const from = activeSalary.effective_from > salaryToday ? activeSalary.effective_from : salaryToday;
        const { error: salaryError } = decision.kind === 'split'
          ? await salaryRpc('save_employee_salary', { _user_id: user.id, _weekly_salary: Number(activeSalary.weekly_salary), _effective_from: from, _splits: toRpcSplits(decision.rows) })
          : await salaryRpc('end_employee_salary', { _user_id: user.id, _last_day: shiftDate(salaryToday, -1) });
        queryClient.invalidateQueries({ queryKey: ['employee-salary'] });
        queryClient.invalidateQueries({ queryKey: ['salary-labor'] });
        if (salaryError) {
          toast({ title: 'Profile saved, salary not updated', description: salaryError.message, variant: 'destructive' });
        }
      }

      toast({ title: 'Profile saved' });
      setHasChanges(false);
      queryClient.invalidateQueries({ queryKey: ['schedule-stable'] });
      onUserUpdated();
      onOpenChange(false);
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const renderAccessRow = (location: AccessLocation) => {
                        const assigned = userLocations.includes(location.id);
                        const isDupe = accessLocations.filter(row => row.name === location.name).length > 1;
                        const subtitle = location.brand_name || location.org_name;
                        return (
                          <div key={location.id} className="flex items-center justify-between gap-2 min-h-11">
                            <label htmlFor={`loc-${location.id}`} className="flex items-center gap-2 min-h-11 text-sm text-foreground cursor-pointer">
                              <Checkbox id={`loc-${location.id}`} aria-label={`Can clock in at ${location.name}`}
                                checked={assigned} disabled={!accessReady}
                                onCheckedChange={(checked) => {
                                  const next = checked ? [...new Set([...userLocations, location.id])] : userLocations.filter(id => id !== location.id);
                                  setUserLocations(next);
                                  if (checked) setLocationScheduleVisibility(prev => ({ ...prev, [location.id]: true }));
                                  setAllLocationsEnabled(!!checked && allInScopeChecked(next, scopeLocations));
                                  setHasChanges(true);
                                }}
                              />
                              <span>{location.name}{isDupe && subtitle && <span className="ml-2 text-xs text-muted-foreground">· {String(subtitle)}</span>}<span className="block text-xs text-muted-foreground">Can clock in</span></span>
                            </label>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className={cn('flex items-center gap-1.5 min-h-11', !assigned && 'opacity-50')} tabIndex={!assigned ? 0 : undefined}>
                                  <span className="text-xs text-muted-foreground">On Schedule</span>
                                  <Switch aria-label={`On Schedule at ${location.name}`} aria-disabled={!assigned || !accessReady}
                                    disabled={!assigned || !accessReady}
                                    checked={assigned && locationScheduleVisibility[location.id] !== false}
                                    onCheckedChange={(checked) => {
                                      setLocationScheduleVisibility(prev => ({ ...prev, [location.id]: checked }));
                                      setHasChanges(true);
                                    }}
                                  />
                                </span>
                              </TooltipTrigger>
                              {!assigned && <TooltipContent>Assign this store first</TooltipContent>}
                            </Tooltip>
                          </div>
                        );
  };
  const isAccessGroupOpen = (key: string, stores: AccessLocation[]) => {
    if (accessSearch.trim()) return true;
    if (key in accessExpanded) return accessExpanded[key];
    const loaded = loadedAccess.current?.assignments || [];
    return stores.some(store => loaded.some(row => row.location_id === store.id));
  };
  const accessGroupHeader = ({ level, name, groupKey, open: isOpen, stores }: { level: 'brand' | 'org'; name: string; groupKey: string; open: boolean; stores: AccessLocation[] }) => {
    const count = `${stores.filter(store => userLocations.includes(store.id)).length} of ${stores.length} ${stores.length === 1 ? 'store' : 'stores'}`;
    const label = <span className={cn('text-foreground', level === 'brand' ? 'text-sm font-semibold' : 'text-xs font-medium')}>{name}</span>;
    if (!isSuperAdmin) return <div data-testid={`access-${level}-header`} className="flex items-center justify-between pt-1">{label}<span className="text-xs text-muted-foreground">{count}</span></div>;
    return (
      <button type="button" data-testid={`access-${level}-header`} aria-expanded={isOpen} aria-label={`${name}, ${count}`}
        onClick={() => setAccessExpanded(prev => ({ ...prev, [groupKey]: !isOpen }))}
        className="flex w-full items-center justify-between gap-2 min-h-11 text-left">
        {label}
        <span className="flex items-center gap-1 text-xs text-muted-foreground">{count}<AccessChevron className={cn('h-4 w-4 transition-transform', !isOpen && '-rotate-90')} /></span>
      </button>
    );
  };

  if (!user) return null;

  const canEdit = canEditUser(user.id);
  const statusDisplay = getUserStatusDisplay(user);

  const Head = ({ children, className }: { children: ReactNode; className?: string }) => dock ? <div className={className}>{children}</div> : <DialogHeader className={className}>{children}</DialogHeader>;
  const Title = ({ children, className }: { children: ReactNode; className?: string }) => dock ? <h2 className={`font-semibold leading-none tracking-tight ${className || ''}`}>{children}</h2> : <DialogTitle className={className}>{children}</DialogTitle>;
  const showAccess = accessLocations.length > 0 && isAdmin;
  // One can-view-pay rule for every wage display (header + Work tab): admins, or the person themself.
  const canViewPay = (isAdmin || currentUser?.id === user.id) && !user.wage_hidden;
  const wageText = wageFromToast
    ? (user.hourly_wage != null ? `$${user.hourly_wage.toFixed(2)}/hr` : 'Not linked to Toast yet')
    : `$${user.hourly_wage?.toFixed(2) || '15.00'}/hr`;
  const tabPanel = "mt-4 space-y-4 data-[state=inactive]:hidden";
  const inner = (
    <>
          <Head className="sr-only">
            <Title>Employee Profile</Title>
          </Head>

          {/* Frozen header strip: avatar (zoom) + status | divider | name block */}
          <div className={cn('flex-shrink-0 pb-3 border-b border-border', !dock && 'pr-6 sm:pr-10')}>
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="flex flex-shrink-0 flex-col items-center gap-1.5">
                <div className="relative">
                  <button type="button" aria-label="View photo" onClick={() => setZoomOpen(true)}
                    className="block cursor-pointer rounded-full transition-shadow hover:ring-4 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40">
                    <Avatar data-hdr-avatar className="h-16 w-16 sm:h-20 sm:w-20 ring-2 ring-border">
                      <AvatarImage src={profilePhotoUrl || undefined} className="object-cover" />
                      <AvatarFallback className="text-xl sm:text-2xl bg-muted text-muted-foreground">
                        {fullName?.charAt(0) || user.email.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                  {canEdit && (
                    <>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                      <Button size="icon-sm"
                        variant="secondary"
                        aria-label="Change photo"
                        className="absolute -bottom-1 -right-1 h-6 w-6 sm:h-7 sm:w-7 rounded-full ring-2 ring-background"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={uploadingPhoto}
                      >
                        <Camera className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
                <Badge variant="outline" className="bg-background/60" data-testid="header-status-pill">{statusDisplay.label}</Badge>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 border-l border-border pl-3 sm:pl-4">
                <div data-testid="header-name-row" className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {canEdit ? (
                    <button type="button" aria-label="Edit name" onClick={openNameDialog}
                      className="max-w-full text-left text-lg font-semibold leading-tight text-foreground break-words cursor-pointer rounded-sm underline decoration-dashed decoration-muted-foreground/60 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {fullName || user.email}
                    </button>
                  ) : (
                    <p className="text-lg font-semibold leading-tight text-foreground break-words">{fullName || user.email}</p>
                  )}
                  {nickname && (canEdit ? (
                    <button type="button" aria-label="Edit nickname" onClick={openNameDialog}
                      className="text-sm text-muted-foreground cursor-pointer rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      AKA “{nickname}”
                    </button>
                  ) : (
                    <span className="text-sm text-muted-foreground">AKA “{nickname}”</span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Badge data-testid="header-role-pill" variant={getRoleBadgeVariant(role)} className="shrink-0 gap-1">
                    {getRoleIcon(role)}
                    {getRoleDisplayName(role)}
                  </Badge>
                  {canViewPay && <span data-testid="header-wage" className="text-xs font-medium text-muted-foreground">{wageText}</span>}
                </div>
                <p className="text-xs leading-none text-muted-foreground">Member since {new Date(user.created_at).toLocaleDateString()}</p>
                <div className="flex items-center gap-1 min-h-7 text-xs">
                  <Phone className="h-3 w-3 shrink-0 text-muted-foreground" />
                  {editingPhone && canEdit ? (
                    <Input autoFocus type="tel" aria-label="Phone Number" value={phoneDraft}
                      onChange={(e) => setPhoneDraft(e.target.value)}
                      onBlur={commitPhone}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
                        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); phoneCancelled.current = true; setEditingPhone(false); }
                      }}
                      placeholder="(555) 123-4567" className="h-7 w-40 px-2 text-xs bg-background" />
                  ) : canEdit ? (
                    <button type="button" aria-label={phoneNumber ? 'Edit phone number' : 'Add phone number'} onClick={startPhoneEdit} disabled={phoneSaving}
                      className="truncate text-primary underline underline-offset-2 cursor-pointer rounded-sm hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {phoneNumber || '+ add phone'}
                    </button>
                  ) : phoneNumber ? (
                    <a href={`tel:${phoneNumber}`} className="truncate text-foreground">{phoneNumber}</a>
                  ) : (
                    <span className="text-muted-foreground">No phone</span>
                  )}
                  {phoneSaving && <Loader2 aria-label="Saving phone" className="h-3 w-3 animate-spin text-muted-foreground" />}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="shrink-0 text-muted-foreground">Email</span>
                    <span className="break-words text-foreground">{user.email}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Birthday</span>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          disabled={!canEdit}
                          className={cn(
                            "h-7 gap-1 px-1.5 text-xs font-normal text-foreground hover:bg-muted disabled:opacity-100",
                            !birthday && "text-muted-foreground"
                          )}
                        >
                          <CalendarIcon className="h-3 w-3 text-muted-foreground" />
                          {birthday ? format(birthday, "PPP") : "Select date"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 z-[200]" align="start">
                        <Calendar
                          mode="single"
                          selected={birthday}
                          onSelect={(date) => { setBirthday(date); setHasChanges(true); }}
                          disabled={(date) => date > new Date()}
                          captionLayout="dropdown-buttons"
                          fromYear={1940}
                          toYear={new Date().getFullYear()}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain pb-4">
            <Tabs value={tab} onValueChange={setTab}>
              <div className="sticky top-0 z-10 bg-background pt-3 pb-1">
                <TabsList className="flex w-full justify-start overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
                  <TabsTrigger value="work">Work</TabsTrigger>
                  {showAccess && <TabsTrigger value="access">Location Access</TabsTrigger>}
                  <TabsTrigger value="records">Records</TabsTrigger>
                  {isAdmin && <TabsTrigger value="admin">Admin</TabsTrigger>}
                </TabsList>
              </div>

              <TabsContent value="work" forceMount className={tabPanel}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-foreground">Role</Label>
                    {isAdmin ? (
                    <Select value={role} onValueChange={handleRoleChange}>
                      <SelectTrigger className="bg-background">
                        <SelectValue />
                      </SelectTrigger>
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
                    ) : (
                    <div>
                      <Badge variant={getRoleBadgeVariant(role)} className="gap-1">
                        {getRoleIcon(role)}
                        {getRoleDisplayName(role)}
                      </Badge>
                    </div>
                    )}
                    {canViewPay && (
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-foreground">Hourly Wage</Label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-10 px-3 flex items-center border rounded-md bg-muted/50 text-foreground font-semibold">
                            {wageText}
                          </div>
                          {isAdmin && (
                            <div className="flex gap-1">
                              {!wageFromToast && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onOpenWageDialog(user)}
                              >
                                Edit
                              </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => onOpenWageHistory(user.id)}
                              >
                                History
                              </Button>
                            </div>
                          )}
                        </div>
                        {wageFromToast && (
                          <p className="text-xs text-muted-foreground">From Toast — change pay rates in Toast.</p>
                        )}
                        {wageFromToast && currentLocationId && isAdmin && (
                          <ToastLinkField userId={user.id} currentLocationId={currentLocationId} onLinked={onUserUpdated} />
                        )}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-border p-3 space-y-3">
                    <p className="text-sm font-semibold text-foreground">Punch Clock PINs</p>
                    <EmployeeNewPinField userId={user.id} canManage={isAdmin && currentUser?.id !== user.id} fullName={fullName || user.full_name || user.email} open={open} />
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-foreground">4-digit (legacy)</Label>
                  <Input
                    type="text"
                    maxLength={4}
                    value={employeePin}
                    onChange={(e) => {
                      const value = e.target.value.replace(/\D/g, '');
                      setEmployeePin(value);
                      setHasChanges(true);
                    }}
                    disabled={!canEdit}
                    placeholder="0000"
                    className="text-center tracking-widest font-mono bg-background"
                  />
                      <p className="text-xs text-muted-foreground">4-digit PIN for punch clock</p>
                    </div>
                  </div>
                </div>
              {/* Hours Info (Read-only) */}
              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 rounded-lg bg-muted/50 border border-border">
                  <Label className="text-xs text-muted-foreground">Paid Hours (YTD)</Label>
                  <p className="text-lg font-semibold text-foreground">{user.paid_hours || 0}h</p>
                </div>
                <div className="p-3 rounded-lg bg-muted/50 border border-border">
                  <Label className="text-xs text-muted-foreground">Unpaid Hours (YTD)</Label>
                  <p className="text-lg font-semibold text-foreground">{user.unpaid_hours || 0}h</p>
                </div>
              </div>

              {isManager && currentLocationId && (
                <OriginalShiftsTile userId={user.id} locationId={currentLocationId} />
              )}
              </TabsContent>

              {showAccess && (
                <TabsContent value="access" forceMount className={tabPanel}>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium text-foreground">Location Access</Label>
                    {showAllLocations && (
                      <div className="flex items-center gap-2 min-h-11">
                        <Label htmlFor="all-locations" className="text-xs text-muted-foreground">All Locations</Label>
                        <Switch id="all-locations" aria-label="All Locations"
                          checked={allLocationsChecked}
                          disabled={!accessReady || scopeLoading || scopeLocations.length === 0}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              const next = checkAllInScope(userLocations, scopeLocations);
                              setUserLocations(next);
                              setLocationScheduleVisibility(prev => ({ ...prev, ...Object.fromEntries(next.filter(id => !userLocations.includes(id)).map(id => [id, true])) }));
                            }
                            setAllLocationsEnabled(checked);
                            setHasChanges(true);
                          }}
                        />
                      </div>
                    )}
                  </div>
                  <TooltipProvider>
                    <div className="border border-border rounded-lg p-3 space-y-2 bg-background">
                      {isSuperAdmin && (
                        <Input value={accessSearch} onChange={e => setAccessSearch(e.target.value)}
                          placeholder="Search stores, companies or brands" aria-label="Search stores, companies or brands" />
                      )}
                      {(isSuperAdmin || spansMultipleGroups(accessLocations)) ? (
                        <div className={cn(isSuperAdmin && 'max-h-[28rem] overflow-y-auto pr-1')}>
                          {groupLocationsByBrandOrg(accessLocations, isSuperAdmin ? accessSearch : '').map(brand => {
                            const bKey = `b:${brand.brandKey}`;
                            const bStores = accessLocations.filter(l => (l.brand_id ?? l.brand_name ?? '__other') === brand.brandKey);
                            const bOpen = !isSuperAdmin || isAccessGroupOpen(bKey, bStores);
                            return (
                              <div key={bKey} className="space-y-1">
                                {accessGroupHeader({ level: 'brand', name: brand.brandName, groupKey: bKey, open: bOpen, stores: bStores })}
                                {bOpen && brand.orgs.map(org => {
                                  const oKey = `o:${brand.brandKey}:${org.orgId}`;
                                  const oStores = bStores.filter(l => (l.organization_id ?? l.org_name ?? '__none') === org.orgId);
                                  const oOpen = !isSuperAdmin || isAccessGroupOpen(oKey, oStores);
                                  return (
                                    <div key={oKey} className="pl-3 space-y-1">
                                      {accessGroupHeader({ level: 'org', name: org.orgName, groupKey: oKey, open: oOpen, stores: oStores })}
                                      {oOpen && <div className="pl-3 space-y-2">{org.locations.map(renderAccessRow)}</div>}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      ) : accessLocations.map(renderAccessRow)}
                    </div>
                  </TooltipProvider>
                </div>
                </TabsContent>
              )}

              <TabsContent value="records" forceMount className={cn(tabPanel, 'space-y-6')}>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">Write-ups &amp; signed documents</h3>
                  <EmployeeRecordsSection userId={user.id} employeeName={user.full_name || user.email} />
                </section>
                {canEdit && (
                  <section className="space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">Hiring documents</h3>
                  <I9DocumentsSection userId={user.id} employeeName={user.full_name || user.email} />
                  <div className="pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full gap-2"
                      onClick={() => setI9RequestOpen(true)}
                    >
                      <Shield className="h-4 w-4" />
                      Request Hiring Documents
                    </Button>
                  </div>
                  </section>
                )}
                <section>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium text-foreground flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    Employee Notes
                  </Label>
                  <span className="text-xs text-muted-foreground">Admin/Manager Only</span>
                </div>

                <div className="flex gap-2">
                  <Textarea
                    placeholder="Add a note..."
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    className="min-h-[60px] flex-1 bg-background"
                  />
                  <Button
                    onClick={handleAddNote}
                    disabled={addingNote || !newNote.trim()}
                    size="sm"
                    className="self-end"
                  >
                    Add
                  </Button>
                </div>

                <div className="space-y-2 max-h-[150px] overflow-y-auto">
                  {employeeNotes.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-3">No notes yet</p>
                  ) : (
                    employeeNotes.map((note) => (
                      <div key={note.id} className="p-2 border border-border rounded bg-muted/30 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="flex-1 text-foreground">{note.note}</p>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeleteNote(note.id)}
                            className="h-5 w-5 p-0"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                        <p className="text-muted-foreground">
                          {note.creator?.full_name || 'Unknown'} • {new Date(note.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
                </section>
              </TabsContent>

              {isAdmin && (
                <TabsContent value="admin" forceMount className={tabPanel} data-testid="admin-tab-panel">
                  <div className="space-y-3">
                  <Label className="text-sm font-medium text-foreground">Admin Controls</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" onClick={() => handleToggleStatus()}>
                      {isActive ? 'Deactivate' : 'Activate'}
                    </Button>

                    <Button variant="outline" onClick={() => { onOpenChange(false); onResendInvite(user); }}>
                      Re-invite
                    </Button>

                    <Button variant="outline" disabled={resettingPassword} onClick={() => { onOpenChange(false); onResetPassword(user.id, user.full_name || user.email); }}>
                      <Key className="h-4 w-4 mr-2" />
                      Reset Password
                    </Button>

                    <Button variant="outline" onClick={() => { onOpenChange(false); onSetTempPassword(user); }}>
                      <Key className="h-4 w-4 mr-2" />
                      Set Temp Password
                    </Button>
                  </div>
                  </div>
                  {isAdmin && !isActive && canPermanentlyDelete({ id: currentUser?.id, role: viewerRole }, { id: user.id, is_active: user.is_active, role: user.role, deleted_at: (user as any).deleted_at }) && (
                    <div className="border-t border-border pt-3">
          <Button variant="outline" className="w-full text-destructive hover:text-destructive" onClick={() => setPermDeleteOpen(true)}>
            <Trash2 className="h-4 w-4 mr-2" />
            Permanently delete
          </Button>
          <PermanentDeleteEmployeeDialog
            open={permDeleteOpen}
            onOpenChange={setPermDeleteOpen}
            userId={user.id}
            fullName={user.full_name || user.email}
            onDeleted={() => { onOpenChange(false); onUserUpdated(); }}
          />
          </div>
                  )}
                </TabsContent>
              )}
            </Tabs>
          </div>

          {/* Save Button */}
          {canEdit && (
            <div className={`flex-shrink-0 pt-4 border-t border-border${dock ? " sticky bottom-0 z-10 bg-background pb-3 pr-[88px]" : ""}`}>
              <Button
                className="w-full"
                onClick={() => handleSave()}
                disabled={saving || !accessReady}
              >
                {saving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  'Save Changes'
                )}
              </Button>
            </div>
          )}
    </>
  );

  return (
    <>
      {dock ? <div className="duo-emp-dock flex flex-col">{inner}</div> : (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="duo-slide w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          {inner}
        </DialogContent>
      </Dialog>
      )}

      {salaryPrompt && activeSalary && user && (
        <SalaryStoreChangeDialog
          open
          personName={fullName.trim() || user.full_name || 'This person'}
          salary={activeSalary}
          added={salaryPrompt.added}
          removed={salaryPrompt.removed}
          keptStores={accessLocations.filter(l => userLocations.includes(l.id)).map(l => ({ id: l.id, name: l.name }))}
          storeName={(id) => accessLocations.find(l => l.id === id)?.name ?? 'Store'}
          changeDate={activeSalary.effective_from > salaryToday ? activeSalary.effective_from : salaryToday}
          canManage={canManageSalary}
          busy={salaryBusy}
          onCancel={() => setSalaryPrompt(null)}
          onDecide={async (d) => {
            salaryDecision.current = d;
            setSalaryBusy(true);
            await handleSave(true, true);
            setSalaryBusy(false);
            setSalaryPrompt(null);
          }}
        />
      )}
      {activeSalary && user && (
        <SalaryDeactivateDialog
          open={confirmSalaryDeactivate}
          personName={fullName.trim() || user.full_name || 'This person'}
          weeklySalary={Number(activeSalary.weekly_salary)}
          today={salaryToday}
          onCancel={() => setConfirmSalaryDeactivate(false)}
          onConfirm={() => { setConfirmSalaryDeactivate(false); handleToggleStatus(true); }}
        />
      )}
      <AlertDialog open={!!crossWarning} onOpenChange={(next) => { if (!next) setCrossWarning(null); }}>
        <AlertDialogContent>
          {crossWarning && (() => { const text = crossScopeWarningText(crossWarning.warning); return (
            <AlertDialogHeader>
              <AlertDialogTitle>{text.title}</AlertDialogTitle>
              <AlertDialogDescription>{text.body}</AlertDialogDescription>
            </AlertDialogHeader>
          ); })()}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const pending = crossWarning; setCrossWarning(null); handleSave(pending?.confirmedNoStores ?? false, true); }}>Continue</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmNoStores} onOpenChange={setConfirmNoStores}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove access to every store?</AlertDialogTitle>
            <AlertDialogDescription>This person will have no assigned stores and cannot clock in at any store. Save anyway?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => handleSave(true)}>Save with no stores</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
        <DialogContent style={{ width: 'min(80vw, 420px)' }} className="border-0 bg-transparent p-0 shadow-none [&>button.absolute]:bg-background [&>button.absolute]:shadow-md">
          <DialogHeader className="sr-only"><DialogTitle>{fullName || user.email} photo</DialogTitle><DialogDescription>Large profile photo</DialogDescription></DialogHeader>
          {profilePhotoUrl ? (
            <img src={profilePhotoUrl} alt={`${fullName || user.email} profile photo`} style={{ width: '100%', height: 'auto', aspectRatio: '1 / 1' }} className="rounded-[22px] object-cover shadow-[0_20px_50px_rgba(0,0,0,0.25)]" />
          ) : (
            <div data-testid="zoom-initials" style={{ aspectRatio: '1 / 1' }} className="flex w-full items-center justify-center rounded-[22px] bg-muted text-8xl text-muted-foreground shadow-[0_20px_50px_rgba(0,0,0,0.25)]">
              {fullName?.charAt(0) || user.email.charAt(0).toUpperCase()}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={nameDialogOpen} onOpenChange={(next) => { if (!nameSaving) setNameDialogOpen(next); }}>
        <AppDialogContent className="max-w-sm">
          <AppDialogHeader><DialogTitle>Edit name</DialogTitle></AppDialogHeader>
          <AppDialogBody>
          <form id="employee-profile-dialog-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); saveNameDialog(); }}>
            <div className="space-y-2">
              <Label htmlFor="edit-full-name">Full name</Label>
              <Input id="edit-full-name" autoFocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} className="bg-background" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-nickname">Nickname <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="edit-nickname" value={nickDraft} onChange={(e) => setNickDraft(e.target.value)}
                placeholder="Preferred first name" className="bg-background" />
              <p className="text-xs text-muted-foreground">If set, replaces first name in display. Leave blank to clear.</p>
            </div>
            {genderAvailable && (
              <div className="space-y-2">
                <Label htmlFor="edit-gender">Gender <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Select
                  value={genderDraft ?? GENDER_UNSET}
                  onValueChange={(value) => setGenderDraft(value === GENDER_UNSET ? null : normalizeProfileGender(value))}
                >
                  <SelectTrigger id="edit-gender" aria-label="Gender" className="bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="z-[200]">
                    <SelectItem value={GENDER_UNSET}>Not set</SelectItem>
                    {PROFILE_GENDER_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </form>
          </AppDialogBody>
          <AppDialogFooter className="sm:flex-col">
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setNameDialogOpen(false)} disabled={nameSaving}>Cancel</Button>
              <Button type="submit" form="employee-profile-dialog-form" disabled={nameSaving || !nameDraft.trim()}>{nameSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
            </div>
          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>
      <ImageCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        imageSrc={tempImageSrc}
        onCropComplete={handleCropComplete}
      />

      {user && (
        <I9RequestDialog
          open={i9RequestOpen}
          onOpenChange={setI9RequestOpen}
          employee={{ id: user.id, full_name: user.full_name || user.email }}
        />
      )}
    </>
  );
}

const OUTCOME_LABEL: Record<OriginalShiftOutcome, string> = {
  kept: 'Kept',
  gave_away: 'Gave away',
  moved_off: 'Moved off',
  removed: 'Removed',
};

function fmtTime(t: string | null) {
  if (!t) return '';
  const d = DateTime.fromFormat(t.slice(0, 5), 'HH:mm');
  return d.isValid ? d.toFormat('h:mma').toLowerCase() : t;
}

function OriginalShiftsTile({ userId, locationId }: { userId: string; locationId: string }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError } = useOriginalShiftStats(userId, locationId);
  if (isError) return null;
  return (
    <div className="p-3 rounded-lg bg-muted/50 border border-border">
      <Label className="text-xs text-muted-foreground">Original shifts (last 90 days + upcoming)</Label>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !data || data.og_shifts === 0 ? (
        <p className="text-sm text-muted-foreground">No original schedule data yet</p>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            className="w-full text-left text-sm font-semibold text-foreground flex items-center justify-between gap-2"
            aria-expanded={open}
          >
            <span>
              Kept {data.kept} of {data.og_shifts} · Gave away {data.gave_away} · Moved off {data.moved_off} · Removed {data.removed}
            </span>
            <span className="text-xs text-muted-foreground shrink-0">{open ? 'Hide' : 'Details'}</span>
          </button>
          {open && (
            <ul className="mt-2 space-y-1 max-h-60 overflow-y-auto">
              {data.details.map((d, i) => (
                <li key={i} className="text-xs text-foreground flex justify-between gap-2 border-t border-border pt-1">
                  <span>
                    {DateTime.fromFormat(d.shift_date, 'yyyy-MM-dd').toFormat('EEE MMM d')} {fmtTime(d.start_time)}–{fmtTime(d.end_time)}
                  </span>
                  <span className="text-muted-foreground text-right">
                    {OUTCOME_LABEL[d.outcome]}
                    {d.to_user_name ? ` → ${d.to_user_name}` : ''}
                    {d.changed_by_name ? ` (by ${d.changed_by_name})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
