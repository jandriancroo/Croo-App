import { useState, useRef, useEffect, useMemo, Suspense } from "react";
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { useScheduleApproval } from "@/hooks/useScheduleApproval";
import { ScheduleApprovalBanner } from "@/components/schedule/ScheduleApprovalBanner";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDuo } from "@/hooks/useDuo";
import { useScheduleData } from "@/hooks/useScheduleData";
import { useSchedulePreferences } from "@/hooks/useSchedulePreferences";
import { invalidatePunchViews } from '@/lib/punchEditGuard';
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Clock, CalendarPlus, LayoutGrid, FileDown, Plus, Settings, Calendar, Copy, Trash2, Wrench, ChevronDown, AlertTriangle, History, Minimize2, Maximize2, Printer } from "lucide-react";
import { TheoOrbIcon } from "@/components/dock/TheoOrbIcon";
import { shareSchedulePdf } from "@/utils/shareSchedulePdf";
import { exportScheduleToPrint } from "@/utils/exportSchedulePrint";
import { Badge } from "@/components/ui/badge";
import { DateNavigator } from "@/components/ui/date-navigator";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";

import { ScheduleActionInfo, SCHEDULE_ACTION_INFO } from "@/components/schedule/ScheduleActionInfo";
import { copyConfirmText } from "@/lib/scheduleCopy";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { format, endOfWeek, addWeeks, startOfWeek } from "date-fns";
import { DndContext, DragEndEvent, DragStartEvent, DragOverlay, useSensor, useSensors, PointerSensor, TouchSensor, closestCenter } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ShiftCard } from "@/components/schedule/ShiftCard";
import { EventRow } from "@/components/schedule/EventRow";
import { EmployeeRow, rowIdSuffix, stripRowIdSuffix } from "@/components/schedule/EmployeeRow";
const EditShiftDialog = lazyWithRetry(() => import("@/components/schedule/EditShiftDialog").then(m => ({ default: m.EditShiftDialog })));
import { ConflictWarningDialog } from "@/components/schedule/ConflictWarningDialog";
import { CrossLocationFlagsContext } from "@/components/schedule/CrossLocationFlag";
import { useCrossLocationFlags, crossLocationConflicts } from "@/hooks/useCrossLocationFlags";
import { MobileScheduleView } from "@/components/schedule/MobileScheduleView";
const MobileShiftDialog = lazyWithRetry(() => import("@/components/schedule/MobileShiftDialog").then(m => ({ default: m.MobileShiftDialog })));
import { LaborTotals } from "@/components/schedule/LaborTotals";
import { LiveStatusBadge } from "@/components/schedule/LiveStatusBadge";
const DayBreakdownDialog = lazyWithRetry(() => import("@/components/schedule/DayBreakdownDialog").then(m => ({ default: m.DayBreakdownDialog })));
const AutoScheduleWizard = lazyWithRetry(() => import("@/components/schedule/AutoScheduleWizard").then(m => ({ default: m.AutoScheduleWizard })));
const ScheduleHistoryPanel = lazyWithRetry(() => import("@/components/schedule/ScheduleHistoryPanel").then(m => ({ default: m.ScheduleHistoryPanel })));
import { UpdatePreviewSheet } from "@/components/schedule/UpdatePreviewSheet";
import { useLocationStations } from "@/hooks/useLocationStations";
import { groupPeopleByStation } from "@/utils/groupShiftsByStation";
import { useScheduleLaborRules } from "@/hooks/useScheduleLaborRules";
import { paidShiftHours } from "@/utils/shiftUtils";
// StationAssignChip removed — station assignment moved into SmartTap popover
import { StationGroupSection } from "@/components/schedule/StationGroupSection";

import { QuickPunchDialog } from '@/components/schedule/QuickPunchDialog';
import { setDuoPageActions, clearDuoPageActions } from '@/lib/duoPageActions';
import { DuoPage } from '@/components/duo/DuoPage';
import { ScheduleProfileOverlay } from "@/components/schedule/ScheduleProfileOverlay";
import type { Profile as ScheduleProfile } from "@/hooks/useScheduleData";
import { useStoreClosures } from "@/hooks/useStoreClosures";
import { closureReason, STORE_CLOSED_LABEL } from "@/lib/storeClosures";
import { useScheduleHiddenEmployees } from "@/lib/scheduleHiddenEmployees";
import { HiddenEmployeesPill } from "@/components/schedule/HiddenEmployeesPill";
import { getDisplayName } from "@/utils/displayName";
export default function Schedule() {
  const navigate = useNavigate();
  const phoneLayout = useIsMobile();
  const duo = useDuo();
  // Open Duo shows the full desktop weekly grid (templates + tools); only phone widths use the phone view.
  const isMobile = phoneLayout;

  const data = useScheduleData();
  // Cross-store flags for the viewed week (server function cross_location_shift_flags, 0158).
  const crossLocationFlags = useCrossLocationFlags(
    data.currentLocation?.id,
    format(data.weekDays[0], "yyyy-MM-dd"),
    format(data.weekDays[data.weekDays.length - 1], "yyyy-MM-dd"),
    !isMobile,
  );
  const {
    currentWeekStart, setCurrentWeekStart, weekDays, holidays, blackoutDates, locationSettings,
    isPublishing, currentUserId, scheduleId, isPublished, publishedSnapshot, shifts, lastWeekShifts,
    events, profiles, templates, availabilityRequests, lastStatusChangedByName, lastStatusAction,
    loading, hasPendingChanges, pendingChangesCount, canViewAllWages, isAdmin, isManager, canEditSchedule, currentLocation,
    fetchScheduleData, checkForConflicts, executeShiftOperation, handleClearSchedule,
    handleCopySchedule, prepareCopySchedule, isCopying, ensureScheduleId, handlePreviousWeek, handleNextWeek, handleGoLive, handleUpdate,
    handleWithdrawSchedule, handleRoleChange, handleDragReorder, handleSmartTap,
    getWeekLabel, isCurrentWeek, queryClient, scheduleQueryKey, getTodayInTimezone,
    lastStatusChangedAt,
  } = data;
  // Store Closures (RC-110): gray + label only; scheduling and punches still work on a closed day.
  const { closures: storeClosures } = useStoreClosures(currentLocation?.id);
  // RC-115 "Hide employee this week": browser-local view preference per store + week. Only hides rows on
  // this grid; profiles/shifts (labor totals, hours, labor %, copy week) are never filtered by it.
  const hiddenWeekKey = format(currentWeekStart, "yyyy-MM-dd");
  const { hiddenIds, hideEmployee, showEmployee, showAll: showAllHidden } = useScheduleHiddenEmployees(currentLocation?.id, hiddenWeekKey);

  // Deep link (?location=&week=): read once per link, switch store if needed, then jump to the week.
  const [searchParams] = useSearchParams();
  const { locations, setCurrentLocation } = useAppLocation();
  const appliedLinkRef = useRef<string | null>(null);
  useEffect(() => {
    const loc = searchParams.get("location");
    const week = searchParams.get("week");
    const key = `${loc ?? ""}|${week ?? ""}`;
    if ((!loc && !week) || appliedLinkRef.current === key) return;
    if (loc && currentLocation?.id !== loc) {
      const target = locations.find(l => l.id === loc);
      if (!target) return; // wait for the store list
      // Keep the deep link as the destination (the store switch otherwise goes to the dashboard).
      setCurrentLocation(target, `/schedule?${searchParams.toString()}`);
      return; // re-runs once the store has switched
    }
    if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) {
      const [y, m, d] = week.split("-").map(Number);
      setCurrentWeekStart(startOfWeek(new Date(y, m - 1, d), { weekStartsOn: 1 }));
    }
    appliedLinkRef.current = key;
  }, [searchParams, currentLocation?.id, locations, setCurrentLocation, setCurrentWeekStart]);
  const { data: scheduleLaborRules } = useScheduleLaborRules(currentLocation?.id);

  const shiftsSig = useMemo(() => shifts.map((s: any) => `${s.id}${s.user_id}${s.start_time}${s.end_time}${s.is_time_off ? 1 : 0}`).join("|"), [shifts]);
  const approval = useScheduleApproval(scheduleId, currentLocation?.id, isPublished, shiftsSig);
  const onApprovalChanged = () => { fetchScheduleData(false); };

  // Local UI state
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const stickyHeaderScrollRef = useRef<HTMLDivElement>(null);
  const scheduleBodyRef = useRef<HTMLDivElement>(null);
  const [navbarHeight, setNavbarHeight] = useState(52);
  // Employee profile opened from the hours popover's "View profile" — overlay on the schedule, no navigation.
  const [profileOverlayUser, setProfileOverlayUser] = useState<ScheduleProfile | null>(null);
  const openProfileOverlay = (profile: ScheduleProfile) => setProfileOverlayUser(profile);
  const [withdrawDialogOpen, setWithdrawDialogOpen] = useState(false);
  const [activeShift, setActiveShift] = useState<any>(null);
  const [editingShift, setEditingShift] = useState<any>(null);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [pendingShiftData, setPendingShiftData] = useState<any>(null);
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [selectedDayForBreakdown, setSelectedDayForBreakdown] = useState<Date | null>(null);
  const [dayBreakdownOpen, setDayBreakdownOpen] = useState(false);
  const [clearScheduleDialogOpen, setClearScheduleDialogOpen] = useState(false);
  const [copyScheduleDialogOpen, setCopyScheduleDialogOpen] = useState(false);
  const [weeksToAdd, setWeeksToAdd] = useState(1);
  // Copy into a week that already has drafts: Cancel or Merge only (no Replace).
  const [copyMergeConfirm, setCopyMergeConfirm] = useState<{ weeks: number; count: number; range: string } | null>(null);
  const copyRange = (weeks: number) => { const ws = addWeeks(currentWeekStart, weeks); return `${format(ws, "MMM d")}–${format(endOfWeek(ws, { weekStartsOn: 1 }), "MMM d")}`; };
  const runCopy = async (weeks: number) => {
    if (isCopying) return; // double-clicks are ignored
    let plan;
    try { plan = await prepareCopySchedule(weeks); } catch { toast.error("Failed to copy schedule"); return; }
    if (!plan) return;
    setCopyScheduleDialogOpen(false);
    setWeeksToAdd(1);
    if (plan.decision === 'blocked') return; // posted week: no popup, no write
    if (plan.decision === 'confirm') { setCopyMergeConfirm({ weeks, count: plan.shiftCount, range: copyRange(weeks) }); return; }
    const result = await handleCopySchedule(weeks, 'copy');
    if (result === 'confirm') {
      // Drafts landed there a moment ago: ask instead of stacking.
      const again = await prepareCopySchedule(weeks).catch(() => null);
      if (again?.decision === 'confirm') setCopyMergeConfirm({ weeks, count: again.shiftCount, range: copyRange(weeks) });
    }
  };
  const [isCreatingShift, setIsCreatingShift] = useState(false);
  const [newShiftPreset, setNewShiftPreset] = useState<{ userId: string; dayIndex: number; shiftDate: string } | null>(null);
  const [autoScheduleOpen, setAutoScheduleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [updatePreviewOpen, setUpdatePreviewOpen] = useState(false);
  const requestUpdate = () => setUpdatePreviewOpen(true);
  const confirmUpdate = async () => {
    await handleUpdate();
    setUpdatePreviewOpen(false);
  };
  const [roleChangeDialogOpen, setRoleChangeDialogOpen] = useState(false);
  const [pendingRoleChange, setPendingRoleChange] = useState<{ userId: string; userName: string; newRole: string } | null>(null);
  const [currentWeekWarningOpen, setCurrentWeekWarningOpen] = useState(false);
  const [pendingEditAction, setPendingEditAction] = useState<(() => void) | null>(null);
  const { compactView, dragDropEnabled, setCompactView, setDragDropEnabled } = useSchedulePreferences();

  // Auto-compact on tablet (< 1024px), but allow manual override (saved per user)
  const isTablet = typeof window !== 'undefined' && window.innerWidth < 1024;
  const isCompactMode = compactView !== null ? compactView : isTablet;
  const setIsCompactMode = (val: boolean) => setCompactView(val);
  const hideTemplatesBar = !dragDropEnabled;
  

  // Stations (Phase 2) — group schedule by Station → Role when enabled
  const { data: liveStationSettings } = useQuery({
    queryKey: ['schedule-stations-enabled', currentLocation?.id],
    enabled: !!currentLocation?.id,
    staleTime: 10_000,
    refetchOnMount: 'always',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('location_settings')
        .select('stations_enabled')
        .eq('location_id', currentLocation!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const stationsEnabled = liveStationSettings?.stations_enabled ?? !!(locationSettings as any)?.stations_enabled;
  const { stations } = useLocationStations(currentLocation?.id);
  const useStationGrouping = stationsEnabled && stations.length > 0;

  // Measure actual navbar height for sticky offset
  useEffect(() => {
    const measureHeader = () => {
      const headers = document.querySelectorAll('header');
      for (const header of headers) {
        if (header.offsetHeight > 0 && getComputedStyle(header).position === 'sticky') {
          setNavbarHeight(header.getBoundingClientRect().height);
          break;
        }
      }
    };
    if (document.documentElement.classList.contains('duo')) { setNavbarHeight(0); return; }
    measureHeader();
    window.addEventListener('resize', measureHeader);
    return () => window.removeEventListener('resize', measureHeader);
  }, []);

  const emptySensors = useMemo(() => [], []);
  const activeSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  const isTeamMemberView = !canEditSchedule;
  const isTeamMemberDesktopView = !isMobile && isTeamMemberView;
  // Mobile: pass full data — MobileScheduleView applies its own canSeeFullSchedule gating
  const mobileShifts = shifts;
  const mobileProfiles = profiles;
  const filteredProfiles = isTeamMemberDesktopView && currentUserId ? profiles.filter(p => p.id === currentUserId) : profiles;
  const filteredShifts = isTeamMemberDesktopView && currentUserId ? shifts.filter(s => s.user_id === currentUserId) : shifts;

  // Wrapper to show warning when editing current week
  const wrapEditAction = (action: () => void) => {
    if (isCurrentWeek() && isPublished) {
      setPendingEditAction(() => action);
      setCurrentWeekWarningOpen(true);
    } else {
      action();
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveShift(event.active.data.current);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveShift(null);
    if (!over) return;

    const activeId = stripRowIdSuffix(String(active.id));
    const isEmployeeDrag = profiles.some(p => p.id === activeId);
    if (isEmployeeDrag) {
      // Employee row drags only reorder within the same section now.
      // Role changes happen exclusively on the User Management page.
      const overRowId = stripRowIdSuffix(String(over.id));
      if (activeId !== overRowId) {
        const result = await handleDragReorder(activeId, overRowId);
        if (result?.type === 'role_change') {
          // Intentionally ignored — roles are managed in User Management.
        }
      }
      return;
    }

    // A blank week has no schedule row until the first shift lands (opening a week never creates one).
    const sid = scheduleId ?? (active.data.current?.isTemplate ? await ensureScheduleId().catch(() => null) : null);
    if (!sid) return;
    const overId = stripRowIdSuffix(over.id as string);
    const lastHyphenIndex = overId.lastIndexOf("-");
    const dayIndex = parseInt(overId.substring(lastHyphenIndex + 1));
    const userId = overId.substring(5, lastHyphenIndex);
    const shiftDate = format(weekDays[dayIndex], "yyyy-MM-dd");

    if (userId === "unassigned") {
      toast.error("Shifts must be assigned to an employee");
      return;
    }

    // Template drags carry the template's times; moving a shift carries the shift's own.
    const draggedShift = active.data.current?.isTemplate ? active.data.current?.template : active.data.current;
    const detectedConflicts = withCrossLocationConflicts(checkForConflicts(userId, dayIndex, shiftDate, draggedShift), userId, shiftDate, draggedShift);
    if (detectedConflicts.length > 0) {
      setPendingShiftData({ type: active.data.current?.isTemplate ? "template" : "move", active, userId, dayIndex, shiftDate });
      setConflicts(detectedConflicts);
      setConflictDialogOpen(true);
      return;
    }

    if (isCurrentWeek() && isPublished) {
      setPendingEditAction(() => () => executeShiftOperation(active, userId, dayIndex, shiftDate));
      setCurrentWeekWarningOpen(true);
    } else {
      await executeShiftOperation(active, userId, dayIndex, shiftDate);
    }
  };

  // Cross-store overlap warning: same warn-only dialog as time off, for published or pending shifts at another store.
  const withCrossLocationConflicts = (detected: any[], userId: string, shiftDate: string, times: any) => {
    const name = profiles.find((p: any) => p.id === userId)?.full_name ?? "";
    const t = times?.isTemplate || times?.template ? (times.template ?? times) : times;
    return [...detected, ...crossLocationConflicts(crossLocationFlags, userId, [shiftDate], t, name)];
  };

  const handleConflictConfirm = async () => {
    if (!pendingShiftData) return;
    setConflictDialogOpen(false);
    await executeShiftOperation(pendingShiftData.active, pendingShiftData.userId, pendingShiftData.dayIndex, pendingShiftData.shiftDate);
    setPendingShiftData(null);
    setConflicts([]);
  };

  const onSmartTap = async (userId: string, dayIndex: number, shiftDate: string, template: any, stationId?: string | null) => {
    // Cross-store check BEFORE saving: handleSmartTap saves right away when there is no time-off conflict.
    const crossConflicts = withCrossLocationConflicts([], userId, shiftDate, template);
    if (crossConflicts.length > 0) {
      const timeOffConflicts = checkForConflicts(userId, dayIndex, shiftDate, template);
      const fakeActive = { data: { current: { isTemplate: true, template, stationId: stationId ?? null } }, isTemplate: true, template };
      setPendingShiftData({ type: "template", active: fakeActive, userId, dayIndex, shiftDate });
      setConflicts([...timeOffConflicts, ...crossConflicts]);
      setConflictDialogOpen(true);
      return;
    }
    const result = await handleSmartTap(userId, dayIndex, shiftDate, template, stationId);
    if (!result) return;
    if (result.type === 'conflict') {
      setPendingShiftData({ type: "template", active: result.fakeActive, userId: result.userId, dayIndex: result.dayIndex, shiftDate: result.shiftDate });
      setConflicts(result.conflicts);
      setConflictDialogOpen(true);
    } else if (result.type === 'current_week_warning') {
      setPendingEditAction(() => result.action);
      setCurrentWeekWarningOpen(true);
    }
  };

  const onNewShiftFromCell = (userId: string, dayIndex: number, shiftDate: string) => {
    wrapEditAction(() => {
      setNewShiftPreset({ userId, dayIndex, shiftDate });
      setIsCreatingShift(true);
    });
  };

  const buildPrintData = () => {
    const printProfiles = profiles.map((p: any) => ({ id: p.id, fullName: p.full_name, role: p.role }));
    const printShifts = shifts.map((s: any) => {
      const dayIdx = (new Date(s.shift_date).getDay() + 6) % 7;
      return { userId: s.user_id || "", dayIndex: dayIdx, startTime: s.start_time, endTime: s.end_time, isTimeOff: s.is_time_off, templateName: s.template?.template_name, templateColor: s.template?.color, station_id: s.station_id, template: s.template };
    });
    const printEvents = events.map((e: any) => ({ dayIndex: e.day_of_week, name: e.event_name, time: e.event_time }));
    return { locationName: currentLocation?.name || "Schedule", weekStart: currentWeekStart, profiles: printProfiles, shifts: printShifts, events: printEvents, stations: useStationGrouping ? stations : undefined };
  };
  const handlePrintSchedule = () => exportScheduleToPrint(buildPrintData());
  const handleSharePdf = () => shareSchedulePdf(buildPrintData());
  const wrapEditActionRef = useRef<(a: () => void) => void>();
  wrapEditActionRef.current = wrapEditAction;
  const handleSharePdfRef = useRef<() => void>();
  handleSharePdfRef.current = handleSharePdf;

  // ── Duo orb actions (open mode, desktop grid): follow role, store and week state ──
  const [duoPunchOpen, setDuoPunchOpen] = useState(false);
  const { data: duoLaborSource } = useQuery({
    queryKey: ['labor-source-for', currentLocation?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('labor_source_for', { _location_id: currentLocation!.id });
      if (error) throw error;
      return data as string;
    },
    enabled: duo.isOpen && !!currentLocation?.id,
    staleTime: 10 * 60 * 1000,
  });
  const duoIsToastStore = duoLaborSource === 'toast';
  const duoWeekHasToday = (() => { const t = new Date(); t.setHours(0,0,0,0); const w = new Date(currentWeekStart); w.setHours(0,0,0,0); const d = Math.round((t.getTime() - w.getTime()) / 86400000); return d >= 0 && d < 7; })();
  useEffect(() => {
    if (!duo.isOpen || isMobile || !canEditSchedule) return;
    const list: import('@/lib/duoPageActions').DuoPageAction[] = [];
    // Full grid: New Shift = tap a cell (Smart Tap), Punch lives on the phone day view, so neither is here.
    list.push({ label: 'Build with Theo', icon: TheoOrbIcon, run: () => setAutoScheduleOpen(true) });
    list.push({ label: 'Share PDF', icon: FileDown, run: () => handleSharePdfRef.current?.(), disabled: !isPublished });
    list.push({ label: 'View Availability', icon: Calendar, run: () => navigate('/availability') });
    list.push({ label: 'Copy to Future Week', icon: Copy, run: () => setCopyScheduleDialogOpen(true), disabled: !scheduleId, info: SCHEDULE_ACTION_INFO.copy });
    list.push({ label: 'Clear drafts', icon: Trash2, run: () => wrapEditActionRef.current?.(() => setClearScheduleDialogOpen(true)), disabled: !scheduleId, info: SCHEDULE_ACTION_INFO.clear });
    if (isPublished) list.push({ label: 'Withdraw Schedule', icon: AlertTriangle, run: () => setWithdrawDialogOpen(true), info: SCHEDULE_ACTION_INFO.withdraw });
    list.push({ label: 'Schedule Settings', icon: Settings, run: () => navigate('/schedule-settings') });
    setDuoPageActions('schedule', list);
    return () => clearDuoPageActions('schedule');
  }, [duo.isOpen, isMobile, canEditSchedule, scheduleId, isPublished]);



  return (
    <CrossLocationFlagsContext.Provider value={crossLocationFlags}>
    <Layout>
    <DuoPage>
      {isMobile ? (
        <MobileScheduleView
          currentWeekStart={currentWeekStart}
          shifts={mobileShifts.map(s => ({
            ...s,
            template_id: s.template_id,
            breaks: (s as any).breaks,
            template: templates.find(t => t.id === s.template_id) ? {
              position: templates.find(t => t.id === s.template_id)?.template_name.split(' ').slice(0, -3).join(' ') || null,
              color: templates.find(t => t.id === s.template_id)?.color || null,
            } : undefined,
          }))}
          events={events}
          profiles={mobileProfiles}
          onShiftClick={(shift) => setEditingShift(shift)}
          onWeekChange={(newWeek) => {
            queryClient.invalidateQueries({ queryKey: ['schedule', currentLocation?.id, format(newWeek, 'yyyy-MM-dd')] });
            setCurrentWeekStart(newWeek);
          }}
          onUpdate={fetchScheduleData}
          isPublished={isPublished}
          publishedSnapshot={publishedSnapshot}
          scheduleId={scheduleId}
          ensureScheduleId={canEditSchedule ? ensureScheduleId : undefined}
          templates={templates}
          onGoLive={handleGoLive}
          onSendUpdate={requestUpdate}
          onOpenHistory={() => setHistoryOpen(true)}
          onSharePdf={handleSharePdf}
          onRestored={() => fetchScheduleData(false)}
          approval={approval}
          onApprovalChanged={onApprovalChanged}
          isPublishing={isPublishing}
          hasPendingChanges={hasPendingChanges}
          isLoading={loading}
          locationSettings={locationSettings}
          availabilityRequests={availabilityRequests}
          lastWeekShifts={lastWeekShifts}
        />
      ) : (
        <div className={`pb-56 -mx-2${duo.isOpen ? ' duo-sched-grid' : ''}`}>
        {canEditSchedule && <ScheduleApprovalBanner approval={approval} isPublished={isPublished} onChanged={onApprovalChanged} />}
        <DndContext
          sensors={activeSensors}
          onDragStart={isTeamMemberDesktopView ? undefined : handleDragStart}
          onDragEnd={isTeamMemberDesktopView ? undefined : handleDragEnd}
          collisionDetection={closestCenter}
        >
          <div className="relative">
            {/* Sticky floating header */}
            <div
              ref={stickyHeaderRef}
              className="sticky z-30 bg-card rounded-t-xl shadow-[0_8px_30px_-4px_hsl(var(--foreground)/0.15)] border border-border overflow-hidden"
              style={{ top: `${navbarHeight}px` }}
            >
            {/* Header toolbar */}
            <div className="flex items-center gap-2 md:gap-3 px-3 py-1.5 md:px-4 md:pt-2 md:pb-5 border-b border-border duo-sched-toolbar">
              <div className="flex items-center gap-2 md:gap-3 flex-1 min-w-0 overflow-hidden">
                <DateNavigator
                  onPrev={handlePreviousWeek}
                  onNext={handleNextWeek}
                  label={`${format(currentWeekStart, "MMM d")} - ${format(endOfWeek(currentWeekStart, { weekStartsOn: 1 }), "MMM d")}`}
                  leftAlignOnDesktop
                  variant="subtle"
                />
                <Badge variant="outline" className="whitespace-nowrap hidden lg:flex text-xs font-bold uppercase tracking-[0.09em] text-muted-foreground">
                  {getWeekLabel().label}
                </Badge>
                {canEditSchedule && !isTeamMemberDesktopView && (
                  <HiddenEmployeesPill
                    employees={profiles
                      .filter((p) => hiddenIds.has(p.id))
                      .map((p) => ({ id: p.id, name: getDisplayName(p.full_name, p.nickname) }))}
                    onShow={showEmployee}
                    onShowAll={showAllHidden}
                  />
                )}
              </div>
              {canEditSchedule && (
                <div className="flex items-start gap-1.5 flex-shrink-0">

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon-sm" variant="outline" className="h-[46px] w-[46px] rounded-lg border border-border"><Wrench className="h-4 w-4" /></Button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end" className="bg-background z-[60]">
                      <DropdownMenuItem
                        onSelect={(e) => { e.preventDefault(); setIsCompactMode(!isCompactMode); }}
                        className="cursor-pointer flex items-center justify-between gap-3"
                      >
                        <span>Compact View</span>
                        <Switch checked={isCompactMode} onCheckedChange={(v) => setIsCompactMode(!!v)} className="scale-75" />
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={(e) => {
                          e.preventDefault();
                          setDragDropEnabled(hideTemplatesBar);
                        }}
                        className="cursor-pointer flex items-center justify-between gap-3"
                      >
                        <span>Drag and Drop UI</span>
                        <Switch
                          checked={!hideTemplatesBar}
                          onCheckedChange={(v) => setDragDropEnabled(!!v)}
                          className="scale-75"
                        />
                      </DropdownMenuItem>

                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => navigate("/availability")} className="gap-2 cursor-pointer">
                        <Calendar className="h-4 w-4" />View Availability
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setCopyScheduleDialogOpen(true)} disabled={!scheduleId} className="gap-2 cursor-pointer">
                        <Copy className="h-4 w-4" /><span className="flex-1">Copy Schedule to Future Week</span><ScheduleActionInfo text={SCHEDULE_ACTION_INFO.copy} />
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => wrapEditAction(() => setClearScheduleDialogOpen(true))} disabled={!scheduleId} className="gap-2 cursor-pointer text-destructive">
                        <Trash2 className="h-4 w-4" /><span className="flex-1">Clear drafts</span><ScheduleActionInfo text={SCHEDULE_ACTION_INFO.clear} />
                      </DropdownMenuItem>
                      {isPublished && (
                        <DropdownMenuItem onClick={() => setWithdrawDialogOpen(true)} className="gap-2 cursor-pointer text-destructive">
                          <AlertTriangle className="h-4 w-4" /><span className="flex-1">Withdraw Schedule</span><ScheduleActionInfo text={SCHEDULE_ACTION_INFO.withdraw} />
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => navigate("/schedule-settings")} className="gap-2 cursor-pointer">
                        <Settings className="h-4 w-4" />Schedule Settings
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <Button size="xs" variant="outline" onClick={() => setHistoryOpen(true)} className="h-[46px] rounded-lg border border-border gap-1.5 px-2.5" disabled={!scheduleId}>
                    <History className="h-4 w-4" /><span className="hidden lg:inline">History</span>
                  </Button>

                  <Button size="xs" variant="outline" onClick={() => setAutoScheduleOpen(true)} className="h-[46px] rounded-lg border border-border gap-1.5 px-2.5">
                    <TheoOrbIcon size={16} className="text-current" /><span className="hidden lg:inline">Build with Theo</span>
                  </Button>



                  {scheduleId && (
                    <LiveStatusBadge
                      isPublished={isPublished}
                      isPublishing={isPublishing}
                      hasPendingChanges={hasPendingChanges}
                      pendingCount={pendingChangesCount}
                      onGoLive={handleGoLive}
                      onUpdate={requestUpdate}
                      lastStatusChangedAt={lastStatusChangedAt}
                      lastStatusChangedByName={lastStatusChangedByName}
                      lastStatusAction={lastStatusAction}
                      scheduleId={scheduleId}
                      shiftsVersion={shifts}
                      onRestored={onApprovalChanged}
                      approval={approval}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Team member view-only badge */}
            {isTeamMemberDesktopView && (
              <div className="bg-muted/50 px-4 py-2 text-center border-b border-border">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium">View Only</span> — Showing your shifts for this week
                </p>
              </div>
            )}

            {/* Day headers + Events */}
            <div
              ref={stickyHeaderScrollRef}
              className="overflow-x-auto scrollbar-none"
              onScroll={(e) => {
                if (scheduleBodyRef.current && scheduleBodyRef.current.scrollLeft !== e.currentTarget.scrollLeft) {
                  scheduleBodyRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
            <div className="grid grid-cols-[110px_repeat(7,1fr)] md:grid-cols-[130px_repeat(7,1fr)] lg:grid-cols-[180px_repeat(7,1fr)] xl:grid-cols-[200px_repeat(7,1fr)] gap-0 border-b min-w-[700px]" style={{ borderColor: 'hsl(var(--border)/0.45)' }}>
              <div className="font-semibold p-2 border-r text-xs" style={{ borderColor: 'hsl(var(--border)/0.45)' }}></div>
              {weekDays.map((day, index) => {
                const dayString = format(day, "yyyy-MM-dd");
                const dayHolidays = holidays.filter(h => h.holiday_date === dayString);
                const isBlackout = blackoutDates.includes(dayString);
                const closedReason = closureReason(dayString, storeClosures);
                const isToday = dayString === getTodayInTimezone();

                return (
                  <div
                    key={index}
                    className={`relative text-left ${isCompactMode ? 'px-2 py-1' : 'px-3 py-2.5'} border-r last:border-r-0 ${canEditSchedule ? 'cursor-pointer hover:opacity-80 transition-opacity' : ''}`}
                    style={{
                      borderColor: 'hsl(var(--border)/0.45)',
                      ...(isToday ? { background: 'linear-gradient(180deg, hsl(var(--primary)/0.16), hsl(var(--primary)/0.06))' }
                        : closedReason ? { background: 'hsl(var(--muted)/0.75)' } : {}),
                    }}
                    onClick={() => {
                      if (canEditSchedule) {
                        setSelectedDayForBreakdown(day);
                        setDayBreakdownOpen(true);
                      }
                    }}
                  >
                    {isToday && (
                      <div className="absolute top-0 left-0 right-0 h-[3px] bg-primary" />
                    )}
                    <div className={`font-bold uppercase tracking-[0.13em] leading-none ${isCompactMode ? 'text-[9px]' : 'text-[10px]'} ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>{format(day, "EEE")}</div>
                    <div className={`font-bold tracking-tight leading-none ${isToday ? 'text-primary' : 'text-foreground'} ${isCompactMode ? 'text-[13px] mt-0.5' : 'text-[17px] mt-1'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>{format(day, "M/d")}</div>
                    {!isCompactMode && dayHolidays.length > 0 && (
                      <div className="mt-1 space-y-0.5">
                        {dayHolidays.map(holiday => (
                          <div key={holiday.id} className="text-[10px] text-primary font-medium leading-tight text-left">
                            {holiday.holiday_type === 'birthday'
                              ? `🎂 ${holiday.holiday_name.replace(/🎂\s*/, '').split(' ')[0]}'s B-Day`
                              : holiday.holiday_name}
                          </div>
                        ))}
                      </div>
                    )}
                    {closedReason && (
                      <div className={`mt-1 ${isCompactMode ? 'text-[9px]' : 'text-[10px]'} text-muted-foreground font-semibold leading-tight text-left truncate`} title={`Closed · ${closedReason}`} data-testid="schedule-closed-day">
                        Closed{closedReason !== STORE_CLOSED_LABEL ? ` · ${closedReason}` : ''}
                      </div>
                    )}
                    {!isCompactMode && isBlackout && (
                      <div className="mt-1 text-[10px] text-destructive font-medium leading-tight text-left">🚫 Blackout</div>
                    )}
                  </div>
                );
              })}
            </div>


            {!isCompactMode && (
            <div className="border-b border-border">
              <EventRow events={events} scheduleId={scheduleId} isEditable={canEditSchedule} onUpdate={fetchScheduleData} locationId={currentLocation?.id} ensureScheduleId={ensureScheduleId} />
            </div>
            )}
            </div>
            </div>

            {/* Schedule grid content */}
            <div
              ref={scheduleBodyRef}
              className="overflow-x-auto bg-card rounded-b-xl border border-t-0 border-border shadow-md mt-0"
              onScroll={(e) => {
                if (stickyHeaderScrollRef.current && stickyHeaderScrollRef.current.scrollLeft !== e.currentTarget.scrollLeft) {
                  stickyHeaderScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
            >
            <div className="divide-y divide-border">
              {isTeamMemberDesktopView ? (
                filteredProfiles.length > 0 ? (
                  filteredProfiles.map((profile) => (
                    <EmployeeRow
                       key={profile.id}
                       profile={profile}
                       shifts={filteredShifts.filter((s) => s.user_id === profile.id)}
                       templates={templates}
                       availabilityRequests={availabilityRequests.filter((r) => r.user_id === profile.id)}
                       currentWeekStart={currentWeekStart}
                       isEditable={false}
                       onUpdate={fetchScheduleData}
                       canTakeShifts={false}
                       currentUserId={currentUserId || undefined}
                       onEditShift={() => {}}
                       isDraggable={false}
                       isPublished={isPublished}
                       publishedSnapshot={publishedSnapshot}
                       canViewAllWages={canViewAllWages}
                       isCompactMode={isCompactMode}
                       holidays={holidays}
                       storeClosures={storeClosures}
                     onOpenProfile={openProfileOverlay}
                     />
                  ))
                ) : (
                  <div className="p-8 text-center text-muted-foreground">No shifts scheduled for you this week</div>
                )
              ) : (
                (() => {
                  const ROLE_ORDER = ['super_admin', 'org_admin', 'admin', 'manager', 'shift_manager', 'shift_manager_in_training', 'team_member'];
                  const roleLabels: Record<string, string> = {
                    super_admin: 'Super Admins', org_admin: 'Org Admins', admin: 'Admins',
                    manager: 'Managers', shift_manager: 'Shift Managers',
                    shift_manager_in_training: 'Shift Managers in Training', team_member: 'Team Members'
                  };
                  const calcHours = (list: typeof shifts) => list.reduce((total, shift) =>
                    total + paidShiftHours(shift.start_time, shift.end_time, scheduleLaborRules), 0);

                  const renderRoleBlock = (scopedProfiles: typeof profiles) => (
                    <>
                      {ROLE_ORDER.map((roleFilter) => {
                        const roleProfiles = scopedProfiles.filter(p => p.role === roleFilter);
                        if (roleProfiles.length === 0) return null;
                        // RC-115: hide rows visually only; counts + hours below still use roleProfiles / shifts.
                        const visibleRoleProfiles = roleProfiles.filter(p => !hiddenIds.has(p.id));
                        if (visibleRoleProfiles.length === 0) return null;
                        const roleColorClass = ['super_admin', 'org_admin', 'admin'].includes(roleFilter)
                          ? 'bg-role-admin/5'
                          : ['shift_manager', 'shift_manager_in_training', 'manager'].includes(roleFilter)
                          ? 'bg-role-manager/5'
                          : 'bg-role-team-member/5';
                        const roleShifts = shifts.filter(s => roleProfiles.some(p => p.id === s.user_id));
                        const roleTotalHours = calcHours(roleShifts);
                        return (
                          <Collapsible key={roleFilter} defaultOpen={true}>
                            <div className={`${roleColorClass}`}>
                              <CollapsibleTrigger asChild>
                                <button className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-muted/30 transition-colors cursor-pointer">
                                  <div className="flex items-center gap-2">
                                    <ChevronDown className="h-4 w-4 transition-transform duration-200 [&[data-state=open]>svg]:rotate-180" />
                                    <span className="font-semibold text-sm uppercase tracking-wide">{roleLabels[roleFilter] || roleFilter}</span>
                                    <span className="text-xs text-muted-foreground font-normal normal-case">({roleProfiles.length} {roleProfiles.length === 1 ? 'employee' : 'employees'})</span>
                                  </div>
                                  <span className="text-xs text-muted-foreground font-medium">{roleTotalHours.toFixed(1)} hrs</span>
                                </button>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <SortableContext items={visibleRoleProfiles.map(p => p.id)} strategy={verticalListSortingStrategy}>
                                  {visibleRoleProfiles.map((profile) => (
                                    <div key={profile.id} className="relative">
                                      <EmployeeRow
                                        profile={profile}
                                        shifts={shifts.filter((s) => s.user_id === profile.id)}
                                        templates={templates}
                                        availabilityRequests={availabilityRequests.filter((r) => r.user_id === profile.id)}
                                        currentWeekStart={currentWeekStart}
                                        isEditable={canEditSchedule}
                                        onUpdate={fetchScheduleData}
                                        canTakeShifts={canEditSchedule}
                                        currentUserId={currentUserId || undefined}
                                        onEditShift={(shift) => wrapEditAction(() => setEditingShift(shift))}
                                        isDraggable={canEditSchedule}
                                        isPublished={isPublished}
                                        publishedSnapshot={publishedSnapshot}
                                        canViewAllWages={canViewAllWages}
                                        isCompactMode={isCompactMode}
                                        holidays={holidays}
                                        storeClosures={storeClosures}
                                        allShifts={lastWeekShifts}
                                        onSmartTap={onSmartTap}
                                        onNewShift={onNewShiftFromCell}
                                      onOpenProfile={openProfileOverlay}
                                      onHideThisWeek={hideEmployee}
                                      />
                                    </div>
                                  ))}

                                </SortableContext>
                              </CollapsibleContent>
                            </div>
                          </Collapsible>
                        );
                      })}
                    </>
                  );

                  if (!useStationGrouping) {
                    return <>{renderRoleBlock(profiles)}</>;
                  }

                  // Stations mode: outer = stations + Unassigned, inner = flat
                  // list sorted by role. Role appears as a badge on the row,
                  // NOT as a nested grouping (that doubled up with stations).
                  const roleRank = (r?: string | null) => {
                    const i = ROLE_ORDER.indexOf((r ?? 'team_member') as string);
                    return i === -1 ? ROLE_ORDER.length : i;
                  };
                  const sortByRole = (list: typeof profiles) =>
                    [...list].sort((a: any, b: any) => roleRank(a.role) - roleRank(b.role));
                  // View-only: sections are built from `shifts` but never filter it (copy-week / totals keep the full list).
                  const stationSections = groupPeopleByStation(sortByRole(profiles), shifts, stations);
                  return (
                    <>
                      {stationSections.map(({ station, rows, shifts: sectionShifts }) => {
                        const profilesIn = rows.map(r => r.person);
                        // RC-115: visual only; employeeCount / totalHours keep the full section.
                        const visibleProfilesIn = profilesIn.filter((p) => !hiddenIds.has(p.id));
                        const shiftsByPerson = new Map(rows.map(r => [r.person.id, r.shifts]));
                        if (visibleProfilesIn.length === 0 && profilesIn.length > 0) return null;
                        return (
                          <StationGroupSection
                            key={station?.id ?? 'unassigned'}
                            station={station}
                            employeeCount={profilesIn.length}
                            totalHours={calcHours(sectionShifts)}
                          >
                            <SortableContext items={visibleProfilesIn.map((p) => p.id + rowIdSuffix(station?.id ?? null))} strategy={verticalListSortingStrategy}>
                              {visibleProfilesIn.map((profile: any) => (
                                <div key={profile.id} className="relative">
                                  <EmployeeRow
                                    profile={profile}
                                    roleBadge={undefined}
                                    shifts={shiftsByPerson.get(profile.id) ?? []}
                                    templates={templates}
                                    availabilityRequests={availabilityRequests.filter((r) => r.user_id === profile.id)}
                                    currentWeekStart={currentWeekStart}
                                    isEditable={canEditSchedule}
                                    onUpdate={fetchScheduleData}
                                    canTakeShifts={canEditSchedule}
                                    currentUserId={currentUserId || undefined}
                                    onEditShift={(shift) => wrapEditAction(() => setEditingShift(shift))}
                                    isDraggable={canEditSchedule}
                                    isPublished={isPublished}
                                    publishedSnapshot={publishedSnapshot}
                                    canViewAllWages={canViewAllWages}
                                    isCompactMode={isCompactMode}
                                    holidays={holidays}
                                    storeClosures={storeClosures}
                                    allShifts={lastWeekShifts}
                                    onSmartTap={onSmartTap}
                                        onNewShift={onNewShiftFromCell}
                                    stations={stations}
                                    sectionStationId={station?.id ?? null}
                                  onOpenProfile={openProfileOverlay}
                                  onHideThisWeek={hideEmployee}
                                  />
                                </div>
                              ))}

                            </SortableContext>
                          </StationGroupSection>
                        );
                      })}
                    </>
                  );
                })()
              )}
            </div>
            </div>
          </div>

          {/* Visual Key Legend */}
          <div className="flex items-center gap-4 px-2 py-1.5 text-[10px] text-muted-foreground">
            <span className="font-medium">Key:</span>
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-4 rounded border-2 border-dashed border-muted-foreground/60 opacity-70 bg-muted/50" />
              <span>Draft</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-4 rounded ring-2 ring-amber-500 ring-offset-1 bg-primary relative overflow-hidden">
                <div className="absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(0,0,0,0.2) 4px, rgba(0,0,0,0.2) 8px)` }} />
              </div>
              <span>Time-Off Conflict</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-4 rounded bg-muted/30 border border-dashed border-muted-foreground/30" style={{ background: "repeating-linear-gradient(45deg, rgba(150,150,150,0.1), rgba(150,150,150,0.1) 4px, transparent 4px, transparent 8px)" }} />
              <span>Time Off</span>
            </div>
            <div className="ml-auto">
              <Button size="xs" variant="outline" onClick={handlePrintSchedule} className="gap-1.5 text-xs">
                <Printer className="h-3.5 w-3.5" />Print
              </Button>
            </div>
          </div>


          {/* Floating Templates Bar */}
           {canEditSchedule && (
            <div className="fixed bottom-0 left-0 right-0 z-50 overflow-visible">
              <div className="container max-w-7xl mx-auto px-4 overflow-visible">
                <LaborTotals shifts={shifts} profiles={profiles} currentWeekStart={currentWeekStart} scheduleId={scheduleId} isEditable={canEditSchedule} />
              </div>
              {!hideTemplatesBar && (
              <div className="bg-card border-t border-border" style={{ touchAction: 'none' }}>
                <div className="container max-w-7xl mx-auto px-4 py-2 max-h-[35vh] overflow-y-auto overflow-x-auto" style={{ touchAction: 'none' }}>
                  <div className="flex items-start gap-3">
                    <span className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap pt-1 text-muted-foreground">
                      Templates
                    </span>
                    {templates.length > 0 ? (
                      <div className={`flex ${isCompactMode ? 'gap-1 flex-nowrap overflow-x-auto pb-1 pr-4' : 'gap-2 flex-wrap'} flex-1 min-w-0`}>
                        {templates.map((template) => (
                          <ShiftCard key={template.id} shift={{ template, isTemplate: true }} isCompactMode={isCompactMode} />
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <p className="text-muted-foreground text-xs">No templates</p>
                        <Button size="xs" onClick={() => navigate("/shift-templates")} className="text-xs px-2">
                          <Plus className="h-3 w-3 mr-1" />Create
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              )}

            </div>
          )}

          {!isTeamMemberDesktopView && (
            <DragOverlay>{activeShift ? <ShiftCard shift={activeShift} isDragging /> : null}</DragOverlay>
          )}
        </DndContext>

        {/* Dialogs */}
        {canEditSchedule && editingShift && (() => {
          const snapshotShift = publishedSnapshot?.find((s: any) => s.id === editingShift.id);
          const isShiftModified = snapshotShift && (
            snapshotShift.start_time !== editingShift.start_time || snapshotShift.end_time !== editingShift.end_time ||
            snapshotShift.user_id !== editingShift.user_id || snapshotShift.shift_date !== editingShift.shift_date ||
            snapshotShift.template_id !== editingShift.template_id
          );
          const isShiftPublished = isPublished && snapshotShift && !isShiftModified;

          return (
            <Suspense fallback={null}>
              <EditShiftDialog
                open={!!editingShift} onOpenChange={(open) => !open && setEditingShift(null)}
                shift={editingShift} profiles={profiles} templates={templates}
                onUpdate={fetchScheduleData} scheduleId={scheduleId || ""}
                currentWeekStart={currentWeekStart} currentUserId={currentUserId || undefined}
                availabilityRequests={availabilityRequests} isAdmin={isAdmin}
                isShiftPublished={isShiftPublished}
              />
            </Suspense>
          );
        })()}

        {canEditSchedule && (
          <ConflictWarningDialog open={conflictDialogOpen} onOpenChange={setConflictDialogOpen} onConfirm={handleConflictConfirm} conflicts={conflicts} />
        )}

        {canEditSchedule && selectedDayForBreakdown && scheduleId && (
          <Suspense fallback={null}><DayBreakdownDialog open={dayBreakdownOpen} onOpenChange={setDayBreakdownOpen} date={selectedDayForBreakdown} scheduleId={scheduleId} shifts={shifts} profiles={profiles} locationSettings={locationSettings} stations={useStationGrouping ? stations : undefined} /></Suspense>
        )}


        {duo.isOpen && !isMobile && (isAdmin || isManager) && (
          <QuickPunchDialog
            open={duoPunchOpen}
            onOpenChange={setDuoPunchOpen}
            profiles={profiles as any}
            selectedDate={new Date()}
            onPunchCreated={() => { fetchScheduleData(false); invalidatePunchViews(queryClient); }}
          />
        )}
        {canEditSchedule && isCreatingShift && (
          <Suspense fallback={null}>
            <MobileShiftDialog
              open={isCreatingShift} onOpenChange={(open) => { setIsCreatingShift(open); if (!open) setNewShiftPreset(null); }}
              shift={{ id: '', user_id: newShiftPreset?.userId ?? null, day_of_week: newShiftPreset?.dayIndex ?? 0, start_time: '09:00', end_time: '17:00', shift_date: newShiftPreset?.shiftDate || format(currentWeekStart, 'yyyy-MM-dd') }}
              profiles={profiles} isAdmin={canEditSchedule}
              onShiftUpdated={fetchScheduleData} isCreating={true}
              scheduleId={scheduleId} templates={templates} locationId={currentLocation?.id}
              currentWeekStart={currentWeekStart} ensureScheduleId={ensureScheduleId}
            />
          </Suspense>
        )}


        {canEditSchedule && (
          <AlertDialog open={clearScheduleDialogOpen} onOpenChange={setClearScheduleDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear drafts</AlertDialogTitle>
                <AlertDialogDescription>
                  {isPublished
                    ? "This week is posted. Clearing discards unpublished changes and restores the last posted schedule. Posted shifts stay. Shifts that were already worked or already punched are left alone. To unpublish this week, use Withdraw."
                    : "This will delete the draft shifts in this week. This week is not posted, so every shift here is a draft. Shifts that were already worked or already punched are left alone. This cannot be undone."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => { handleClearSchedule(); setClearScheduleDialogOpen(false); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Clear drafts</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}

        {canEditSchedule && (
          <AlertDialog open={withdrawDialogOpen} onOpenChange={setWithdrawDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-5 w-5" />Withdraw Schedule</AlertDialogTitle>
                <AlertDialogDescription>This will unpublish the schedule for this week. Team members will no longer see their shifts until you publish again.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => { handleWithdrawSchedule(); setWithdrawDialogOpen(false); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Withdraw Schedule</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}

        {canEditSchedule && (
          <Dialog open={copyScheduleDialogOpen} onOpenChange={setCopyScheduleDialogOpen}>
            <AppDialogContent>
              <AppDialogHeader>
                <DialogTitle>Copy Schedule to Future Week</DialogTitle>
                <DialogDescription>Copy all shifts from this week to a future week. The schedule will remain unpublished.</DialogDescription>
              </AppDialogHeader>
              <AppDialogBody>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="weeks">Weeks from now</Label>
                  <Input id="weeks" type="number" min="1" value={weeksToAdd} onChange={(e) => setWeeksToAdd(parseInt(e.target.value) || 1)} />
                  <p className="text-sm text-muted-foreground">Target week: {format(addWeeks(currentWeekStart, weeksToAdd), "MMM d, yyyy")} - {format(endOfWeek(addWeeks(currentWeekStart, weeksToAdd), { weekStartsOn: 1 }), "MMM d, yyyy")}</p>
                </div>
              </div>
              </AppDialogBody>
              <AppDialogFooter>
                <Button variant="outline" onClick={() => setCopyScheduleDialogOpen(false)}>Cancel</Button>
                <Button disabled={isCopying} onClick={() => { void runCopy(weeksToAdd); }}>{isCopying ? 'Copying…' : 'Copy Schedule'}</Button>
              </AppDialogFooter>
            </AppDialogContent>
          </Dialog>
        )}

        {canEditSchedule && (
          <AlertDialog open={!!copyMergeConfirm} onOpenChange={(o) => { if (!o && !isCopying) setCopyMergeConfirm(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>That week already has shifts</AlertDialogTitle>
                <AlertDialogDescription>{copyMergeConfirm ? copyConfirmText(copyMergeConfirm.range, copyMergeConfirm.count) : ''}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isCopying}>Cancel</AlertDialogCancel>
                <AlertDialogAction disabled={isCopying} onClick={async (e) => { e.preventDefault(); if (!copyMergeConfirm || isCopying) return; const r = await handleCopySchedule(copyMergeConfirm.weeks, 'merge'); if (r !== 'busy') setCopyMergeConfirm(null); }}>{isCopying ? 'Merging…' : 'Merge'}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}

        <AlertDialog open={roleChangeDialogOpen} onOpenChange={setRoleChangeDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Change User Role?</AlertDialogTitle>
              <AlertDialogDescription>
                Would you like to change {pendingRoleChange?.userName}'s role to {
                  pendingRoleChange?.newRole === 'team_member' ? 'Team Member'
                  : pendingRoleChange?.newRole === 'shift_manager' ? 'Shift Manager'
                  : pendingRoleChange?.newRole === 'shift_manager_in_training' ? 'Shift Manager in Training'
                  : pendingRoleChange?.newRole === 'manager' ? 'Manager'
                  : pendingRoleChange?.newRole
                }?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setPendingRoleChange(null)}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => {
                if (pendingRoleChange) handleRoleChange(pendingRoleChange.userId, pendingRoleChange.newRole, pendingRoleChange.userName);
                setPendingRoleChange(null);
                setRoleChangeDialogOpen(false);
              }}>Change Role</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={currentWeekWarningOpen} onOpenChange={setCurrentWeekWarningOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-amber-600"><AlertTriangle className="h-5 w-5" />Editing Active Schedule</AlertDialogTitle>
              <AlertDialogDescription>You're about to edit the <strong>current week's schedule</strong> which is already live. Changes will affect employees who may already be working or have planned their week based on this schedule.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => { setPendingEditAction(null); setCurrentWeekWarningOpen(false); }}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { if (pendingEditAction) pendingEditAction(); setPendingEditAction(null); setCurrentWeekWarningOpen(false); }} className="bg-amber-600 text-white hover:bg-amber-700">Edit Anyway</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      )}

      {currentLocation && autoScheduleOpen && (
        <Suspense fallback={null}><AutoScheduleWizard open={autoScheduleOpen} onOpenChange={setAutoScheduleOpen} currentWeekStart={currentWeekStart} locationId={currentLocation.id} scheduleId={scheduleId} ensureScheduleId={ensureScheduleId} onScheduleGenerated={() => fetchScheduleData(false)} /></Suspense>
      )}

      {historyOpen && (
      <Suspense fallback={null}><ScheduleHistoryPanel open={historyOpen} onOpenChange={setHistoryOpen} scheduleId={scheduleId} weekStartDate={currentWeekStart} onChanged={() => fetchScheduleData(false)} /></Suspense>
      )}
      <ScheduleProfileOverlay
        profile={profileOverlayUser}
        currentLocationId={currentLocation?.id}
        onClose={() => setProfileOverlayUser(null)}
      />

      <UpdatePreviewSheet
        open={updatePreviewOpen}
        onOpenChange={setUpdatePreviewOpen}
        publishedSnapshot={publishedSnapshot || []}
        currentShifts={shifts || []}
        profiles={profiles || []}
        onConfirm={confirmUpdate}
        isSending={isPublishing}
      />
    </DuoPage>
    </Layout>
    </CrossLocationFlagsContext.Provider>
  );
}
