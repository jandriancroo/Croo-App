import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { getDisplayName } from '@/utils/displayName';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, addDays, startOfWeek, isSameDay, addWeeks, subWeeks, isSameWeek } from 'date-fns';
import { Card } from '@/components/ui/card';
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Badge } from '@/components/ui/badge';
import { Users, CalendarPlus, RefreshCw, Circle, UserPlus, CalendarCheck, CheckCircle, Clock, BarChart3, CalendarDays, LayoutGrid, Printer, Share, History } from 'lucide-react';
import { ScheduleUndoButton } from './ScheduleUndoButton';
import { exportDayTimelineToPrint } from '@/utils/exportDayTimelinePrint';
import { DateNavigator } from '@/components/ui/date-navigator';
import { Button } from '@/components/ui/button';
import { ShiftOfferDialog } from './ShiftOfferDialog';
const MobileShiftDialog = lazyWithRetry(() => import('./MobileShiftDialog').then(m => ({ default: m.MobileShiftDialog })));
const MobileAddScheduleSheet = lazyWithRetry(() => import('./MobileAddScheduleSheet').then(m => ({ default: m.MobileAddScheduleSheet })));
const MobileBuildScheduleWizard = lazyWithRetry(() => import('./MobileBuildScheduleWizard').then(m => ({ default: m.MobileBuildScheduleWizard })));
import { MobileShiftCard } from './MobileShiftCard';
import { MobileMyWeekList, formatMyWeekRange } from './MobileMyWeekList';
import { useToastShifts, type ToastShiftRow } from '@/hooks/useToastShifts';
import { useToastFreshness } from '@/hooks/useToastFreshness';
import { setDuoPageActions, clearDuoPageActions, type DuoPageAction } from '@/lib/duoPageActions';
import { Clock as ClockIcon, CalendarPlus as CalendarPlusIcon, LayoutGrid as LayoutGridIcon, CalendarDays as CalendarDaysIcon, FileDown as FileDownIcon } from 'lucide-react';
import { QuickPunchDialog } from './QuickPunchDialog';
import { ScheduleActionSplitButton } from './ScheduleActionSplitButton';
import { PageTitle } from '@/components/PageTitle';
import { EditPunchDialog } from './EditPunchDialog';
import { invalidatePunchViews, usePunchViewsRefresh } from '@/lib/punchEditGuard';
import { MobileEventDialog } from './MobileEventDialog';
import { DayInsightsBar } from './DayInsightsBar';
// Option6TodayContent kept as standalone component for potential reuse

import { useUserRole } from '@/hooks/useUserRole';
import { useTeamScheduleVisibility } from '@/hooks/useTeamScheduleVisibility';
import { EventsSection } from '@/components/today/EventsSection';
import { useAuth } from '@/lib/auth';
import { formatTime12Hour } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { useLocation } from '@/hooks/useLocation';
import { useStoreClosures } from '@/hooks/useStoreClosures';
import { closureReason, STORE_CLOSED_LABEL } from '@/lib/storeClosures';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { AvailabilityRequest } from '@/hooks/useScheduleData';

import { getTodayInTimezone, getTimezoneOffset, formatTimeDisplay, getDayOfWeekInTimezone, parseDateStringInTimezone, getEndOfDateStringInTimezone, getBusinessDateForTimestamp } from '@/utils/timezoneUtils';
import { filterEventsByRole } from '@/utils/eventRoleFilter';
import { useLocationStations, type LocationStation } from '@/hooks/useLocationStations';
import { effectiveStationId, type StationResolvable } from '@/utils/groupShiftsByStation';

interface Profile {
  id: string;
  full_name: string;
  nickname?: string | null;
  profile_photo_url: string | null;
}

interface Shift {
  id: string;
  user_id: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  shift_date: string;
  breaks?: unknown;
  template_id?: string | null;
  template?: {
    position: string | null;
    color: string | null;
  };
}

interface Event {
  id: string;
  event_name: string;
  event_time: string;
  day_of_week: number;
  days_of_week?: number[] | null;
  notes: string | null;
  tagged_roles?: string[] | null;
  is_recurring: boolean;
  category_id?: string | null;
  category?: {
    name: string;
    color: string;
  } | null;
}
import { SchedulePostButton } from "./SchedulePostButton";
import { LiveDot } from "./LiveStatusBadge";
import { ScheduleApprovalBanner } from "./ScheduleApprovalBanner";
import type { useScheduleApproval } from "@/hooks/useScheduleApproval";

interface MobileScheduleViewProps {
  currentWeekStart: Date;
  shifts: Shift[];
  events: Event[];
  profiles: Profile[];
  availabilityRequests?: AvailabilityRequest[];
  onShiftClick?: (shift: Shift) => void;
  onWeekChange?: (weekStart: Date) => void;
  onUpdate?: () => void;
  isPublished?: boolean;
  publishedSnapshot?: any[];
  scheduleId?: string | null;
  /** Blank week: the first New Shift / New Event creates the week's draft schedule (opening a week never does). */
  ensureScheduleId?: () => Promise<string | null>;
  templates?: Array<{
    id: string;
    template_name: string;
    start_time: string;
    end_time: string;
    color: string | null;
  }>;
  onGoLive?: () => void;
  onSendUpdate?: () => void;
  onOpenHistory?: () => void;
  onSharePdf?: () => Promise<void> | void;
  onRestored?: () => void;
  isPublishing?: boolean;
  approval?: ReturnType<typeof useScheduleApproval> | null;
  onApprovalChanged?: () => void;
  hasPendingChanges?: boolean;
  isLoading?: boolean; // Show skeleton cards while loading
  locationSettings?: { hours_open?: string; hours_close?: string; break_coverage_enabled?: boolean } | null;
  lastWeekShifts?: Array<{ user_id: string | null; template_id: string | null; shift_date: string }>;
}

interface DayPunch {
  id: string;
  user_id: string;
  clockInTime: string;
  clockOutTime: string | null;
  breakStartTime: string | null;
  breakEndTime: string | null;
  breakType: string | null;
  isActive: boolean;
  isOnBreak: boolean;
  profile: Profile;
  hoursWorked: number;
  createdByName: string | null; // Name of manager who created punch if different from employee
  isToast?: boolean; // Read-only punch sourced from Toast (Coop's)
  isLinked?: boolean; // Toast punch paired with a CrooHQ staff profile
  scheduledShift?: {
    id: string;
    start_time: string;
    end_time: string;
    day_of_week: number;
    shift_date: string;
    is_phantom?: boolean;
  } | null;
  shiftId?: string | null; // Matched scheduled shift for this card (null for Toast/unmatched)
}

export function MobileScheduleView({
  currentWeekStart,
  shifts,
  events,
  profiles,
  availabilityRequests = [],
  onShiftClick,
  onWeekChange,
  onUpdate,
  isPublished = false,
  publishedSnapshot,
  scheduleId,
  ensureScheduleId,
  templates = [],
  onGoLive,
  onSendUpdate,
  onOpenHistory,
  onSharePdf,
  onRestored,
  isPublishing = false,
  approval,
  onApprovalChanged,
  hasPendingChanges = false,
  isLoading = false,
  locationSettings = null,
  lastWeekShifts = [],
}: MobileScheduleViewProps) {
  const [activeTab, setActiveTab] = useState<'today' | 'schedule'>(() => {
    const saved = sessionStorage.getItem('mobileScheduleTab');
    return saved === 'today' || saved === 'schedule' ? (saved as 'today' | 'schedule') : 'today';
  });
  const [selectedDate, setSelectedDate] = useState(new Date());
  // My Week (mobile): tapping the center date label cycles Day <-> My Week (own shifts, Mon-Sun).
  const [scheduleViewMode, setScheduleViewMode] = useState<'day' | 'my_week'>('day');
  const isMyWeek = scheduleViewMode === 'my_week';
  const toggleScheduleViewMode = () => setScheduleViewMode(m => (m === 'day' ? 'my_week' : 'day'));
  const [offerDialogOpen, setOfferDialogOpen] = useState(false);
  const [selectedShiftForOffer, setSelectedShiftForOffer] = useState<Shift | null>(null);
  const [shiftDialogOpen, setShiftDialogOpen] = useState(false);
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [isCreatingShift, setIsCreatingShift] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addSheetTab, setAddSheetTab] = useState<'shift' | 'employee'>('shift');
  const [addSheetLockTab, setAddSheetLockTab] = useState(false);
  const [addSheetWeekOverride, setAddSheetWeekOverride] = useState<Date | null>(null);
  const [buildWizardOpen, setBuildWizardOpen] = useState(false);
  const [quickPunchOpen, setQuickPunchOpen] = useState(false);
  const [editPunchOpen, setEditPunchOpen] = useState(false);
  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [previewEvent, setPreviewEvent] = useState<Event | null>(null);
  const [selectedPunch, setSelectedPunch] = useState<{userId: string, userName: string, userPhoto: string | null, punchDate: string, clockInId: string} | null>(null);
  const [_todayEvents, setTodayEvents] = useState<Event[]>([]);
  
  const { isAdmin, isManager, canEditSchedule, role } = useUserRole();
  // Punch tools stay manager-tier only; Scheduling Managers edit schedules, never punches.
  const canEditPunches = isAdmin || isManager;
  const { canSeeFullSchedule, loading: scheduleVisibilityLoading } = useTeamScheduleVisibility();
  const { user } = useAuth();
  const { currentLocation } = useLocation();
  // Store Closures (RC-110): closed days are grayed and labeled only; shifts still work there.
  const { closures: storeClosures } = useStoreClosures(currentLocation?.id);
  const { timezone, closeTime } = useLocationTimezone();
  const queryClient = useQueryClient();

  // Stations grouping (mirrors desktop Schedule.tsx behavior)
  const { data: liveStationSettings } = useQuery({
    queryKey: ['mobile-schedule-stations-enabled', currentLocation?.id],
    enabled: !!currentLocation?.id,
    staleTime: 10_000,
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
  const stationsEnabled = liveStationSettings?.stations_enabled
    ?? !!(locationSettings as any)?.stations_enabled;
  const { stations } = useLocationStations(currentLocation?.id);
  const useStationGrouping = stationsEnabled && stations.length > 0;

  /** Group a flat list by each item's shift station (effectiveStationId — the one resolver). */
  const groupByStation = useCallback(<T,>(items: T[], getShift: (item: T) => StationResolvable | null | undefined) => {
    const buckets = new Map<string | null, T[]>();
    buckets.set(null, []);
    for (const s of stations) buckets.set(s.id, []);
    for (const it of items) {
      const sid = effectiveStationId(getShift(it));
      const key = sid && buckets.has(sid) ? sid : null;
      buckets.get(key)!.push(it);
    }
    const out: { station: LocationStation | null; items: T[] }[] = stations.map(st => ({
      station: st,
      items: buckets.get(st.id) ?? [],
    }));
    const un = buckets.get(null) ?? [];
    if (un.length > 0) out.push({ station: null, items: un });
    return out.filter(s => s.items.length > 0);
  }, [stations]);

  /** A punch's shift (its own shift id, else that person's shift that day) for station grouping. */
  const shiftForPunch = (punch: { user_id?: string | null; shiftId?: string | null }) =>
    ((punch.shiftId && shifts.find(s => s.id === punch.shiftId))
      || dayShifts.find(s => s.user_id === punch.user_id)) as StationResolvable | undefined;

  /** Render a flat list of items either flat, or wrapped in station section headers when grouping is on. */
  const renderMaybeStationGrouped = useCallback(<T,>(
    items: T[],
    getShift: (item: T) => StationResolvable | null | undefined,
    renderItem: (item: T) => JSX.Element | null,
    keyForItem: (item: T) => string,
  ) => {
    if (!useStationGrouping) {
      return <>{items.map(it => <React.Fragment key={keyForItem(it)}>{renderItem(it)}</React.Fragment>)}</>;
    }
    const groups = groupByStation(items, getShift);
    return (
      <>
        {groups.map(({ station, items: groupItems }) => (
          <div key={station?.id ?? 'unassigned'} className="space-y-1.5">
            <div className="flex items-center gap-1.5 px-0.5 pt-1">
              <span
                className="inline-block h-2 w-2 rounded-sm flex-shrink-0"
                style={{ background: station?.color || '#9ca3af' }}
              />
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {station?.name ?? 'Unassigned'}
              </span>
              <span className="text-[10px] text-muted-foreground/70">· {groupItems.length}</span>
            </div>
            {groupItems.map(it => (
              <React.Fragment key={keyForItem(it)}>{renderItem(it)}</React.Fragment>
            ))}
          </div>
        ))}
      </>
    );
  }, [useStationGrouping, groupByStation]);
  
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(currentWeekStart, i));
  
  // Calculate day index within current week - if selectedDate isn't in this week,
  // default to first day of the week to prevent -1 index issues
  const rawDayIndex = weekDays.findIndex(day => isSameDay(day, selectedDate));
  const selectedDayOfWeek = rawDayIndex >= 0 ? rawDayIndex : 0;
  
  // If selectedDate isn't in this week, sync it to first day
  useEffect(() => {
    if (rawDayIndex < 0) {
      setSelectedDate(weekDays[0]);
    }
  }, [rawDayIndex, weekDays]);

  // Memoized today string for query key stability
  const todayStr = useMemo(() => {
    if (!timezone) return null;
    return getTodayInTimezone(timezone);
  }, [timezone]);

  // Determine which date to fetch punches for — today or selected past date
  const punchDateStr = useMemo(() => {
    if (!todayStr) return null;
    const selStr = format(selectedDate, 'yyyy-MM-dd');
    // Only fetch for today or past dates, not future
    if (selStr <= todayStr) return selStr;
    return null;
  }, [selectedDate, todayStr]);

  // Use React Query for punch data — works for today AND past dates
  const { data: dayPunches = [], isLoading: loadingActive, refetch: refetchPunches } = useQuery({
    queryKey: ['schedule-punches', currentLocation?.id, punchDateStr],
    queryFn: async () => {
      if (!currentLocation?.id || !timezone || !punchDateStr) return [];
      
      const targetDayOfWeek = getDayOfWeekInTimezone(timezone);

      // Use DST-safe parseDateStringInTimezone for day boundaries
      const startOfDay = parseDateStringInTimezone(punchDateStr, timezone);
      const startMinus = new Date(startOfDay);
      startMinus.setHours(startMinus.getHours() - 12);
      const startOfDayTime = startMinus.toISOString();

      const endOfDay = getEndOfDateStringInTimezone(punchDateStr, timezone);
      const endOfDayPlus = new Date(endOfDay);
      endOfDayPlus.setHours(endOfDayPlus.getHours() + 12);
      const endOfDayTime = endOfDayPlus.toISOString();
      
      // Parallel queries for all data
      const punchesQuery = supabase
        .from('time_punches')
        .select('id, user_id, punch_time, punch_type, notes, created_by, shift_id')
        .eq('location_id', currentLocation.id)
        .gte('punch_time', startOfDayTime)
        .lte('punch_time', endOfDayTime)
        .order('punch_time', { ascending: true });
      
      const scheduledQuery = supabase
        .from('scheduled_shifts')
        .select('id, user_id, start_time, end_time, day_of_week, shift_date, is_phantom')
        .eq('shift_date', punchDateStr);
      
      const isToday = punchDateStr === todayStr;
      const eventsQuery = isToday
        ? supabase
            .from('schedule_events')
            .select('*, event_categories(name, color)')
            .eq('location_id', currentLocation.id)
            .eq('is_recurring', true)
        : Promise.resolve({ data: [] });
      
      const [punchesRes, scheduledRes, eventsRes] = await Promise.all([
        punchesQuery,
        scheduledQuery,
        eventsQuery
      ]);

      const allPunches = punchesRes.data || [];
      const todayScheduledShifts = (scheduledRes.data || []) as { id: string; user_id: string; start_time: string; end_time: string; day_of_week: number; shift_date: string; is_phantom?: boolean }[];
      const eventsData = (eventsRes as any).data || [];
      
      // Filter events for today only
      if (isToday && eventsData.length > 0) {
        const eventsForToday = eventsData.filter((event: any) => {
          if (event.days_of_week && event.days_of_week.length > 0) {
            return event.days_of_week.includes(targetDayOfWeek);
          }
          return event.day_of_week === targetDayOfWeek;
        }).map((event: any) => ({
          ...event,
          tagged_roles: event.tagged_roles as string[] | null,
          category: event.event_categories
        })).sort((a: any, b: any) => a.event_time.localeCompare(b.event_time));
        
        const roleFilteredEvents = filterEventsByRole(eventsForToday, role);
        setTodayEvents(roleFilteredEvents as Event[]);
      }
      
      // Get creator IDs and user IDs
      const createdByIds = [...new Set(allPunches
        .filter(p => p.created_by && p.created_by !== p.user_id)
        .map(p => p.created_by))] as string[];
      const punchUserIds = [...new Set(allPunches.map(p => p.user_id))];
      
      // Fetch profiles in parallel
      const [creatorRes, profilesRes] = await Promise.all([
        createdByIds.length > 0
          ? supabase.from('profiles').select('id, full_name, nickname').in('id', createdByIds)
          : Promise.resolve({ data: [] }),
        punchUserIds.length > 0
          ? supabase.from('profiles').select('id, full_name, nickname, profile_photo_url').in('id', punchUserIds)
          : Promise.resolve({ data: [] })
      ]);
      
      const creatorMap = new Map((creatorRes.data || []).map(p => [p.id, p.full_name]));
      const profileMap = new Map((profilesRes.data || []).map(p => [p.id, p]));
      
      // Group and process punches
      const userPunches: Record<string, typeof allPunches> = {};
      allPunches.forEach(p => {
        if (!userPunches[p.user_id]) userPunches[p.user_id] = [];
        userPunches[p.user_id].push(p);
      });

      const punchSummaries: DayPunch[] = [];

      // Sanity cap: any "active" shift longer than this is treated as orphaned/stale data
      const MAX_REASONABLE_SHIFT_HOURS = 16;

      Object.entries(userPunches).forEach(([userId, punches]) => {
        // STEP 1: Split the user's punches into discrete shift groups.
        // A new shift starts whenever we see a clock_in (after the previous shift was closed,
        // OR when we see a second clock_in without an intervening clock_out — in which case
        // we treat the prior open shift as orphaned and abandon it).
        type ShiftGroup = {
          shiftId: string | null;
          clockIn: { id: string; punch_time: string; created_by: string | null };
          clockOut: { punch_time: string } | null;
          breakStart: { punch_time: string; notes: string } | null;
          breakEnd: { punch_time: string } | null;
        };
        const shiftGroups: ShiftGroup[] = [];
        let current: ShiftGroup | null = null;

        punches.forEach((p) => {
          if (p.punch_type === 'clock_in') {
            // If there's an open shift with no clock_out, push it (orphaned) and start fresh.
            if (current) shiftGroups.push(current);
            current = {
              shiftId: p.shift_id ?? null,
              clockIn: { id: p.id, punch_time: p.punch_time, created_by: p.created_by },
              clockOut: null,
              breakStart: null,
              breakEnd: null,
            };
            return;
          }
          if (p.punch_type === 'clock_out') {
            if (!current) return; // orphan clock_out, ignore
            if (!current.shiftId && p.shift_id) current.shiftId = p.shift_id;
            current.clockOut = { punch_time: p.punch_time };
            shiftGroups.push(current);
            current = null;
            return;
          }
          if (p.punch_type === 'break_start') {
            if (!current) return;
            if (!current.shiftId && p.shift_id) current.shiftId = p.shift_id;
            current.breakStart = { punch_time: p.punch_time, notes: p.notes || '' };
            current.breakEnd = null;
            return;
          }
          if (p.punch_type === 'break_end') {
            if (!current) return;
            if (!current.shiftId && p.shift_id) current.shiftId = p.shift_id;
            current.breakEnd = { punch_time: p.punch_time };
            return;
          }
        });
        // Don't forget a still-open shift at the end (someone currently clocked in)
        if (current) shiftGroups.push(current);

        if (shiftGroups.length === 0) return;

        // STEP 2: Pick the shift that belongs to the viewed day.
        // CRITICAL: only consider groups whose clock_in OR clock_out is on the viewed
        // local date. This prevents a still-open shift from a LATER day from hijacking
        // the choice when viewing a past date (which would then trip the >16h sanity
        // guard and silently drop the user from the day's completed list).
        const matchesDate = (iso: string) =>
          new Date(iso).toLocaleDateString('en-CA', { timeZone: timezone }) === punchDateStr;

        // A shift belongs to its CLOCK-IN (business) date. Overnight shifts that
        // close after midnight stay anchored to the day they started — they must
        // NOT show up on the next calendar day as "clocked out".
        const candidates = shiftGroups.filter((s) => matchesDate(s.clockIn.punch_time));
        if (candidates.length === 0) return;

        // One card per shift group. Orphaned groups (open, but followed by another
        // clock_in) stay hidden; only the user's last open group can be active.
        const lastGroup = shiftGroups[shiftGroups.length - 1];
        const visibleGroups = candidates.filter((g) => !!g.clockOut || g === lastGroup);
        if (visibleGroups.length === 0) return;

        // Match each group to a scheduled shift: own shiftId first, else the user's
        // closest-start shift on the date, avoiding reuse while an unused one remains.
        const userSched = todayScheduledShifts.filter((s) => s.user_id === userId);
        const minsOfDay = (iso: string) => {
          const [h, m] = new Date(iso)
            .toLocaleTimeString('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false })
            .split(':').map(Number);
          return (h % 24) * 60 + m;
        };
        const startMins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
        const matchedShift = new Map<ShiftGroup, typeof todayScheduledShifts[number]>();
        const usedIds = new Set<string>();
        visibleGroups.forEach((g) => {
          const direct = g.shiftId ? todayScheduledShifts.find((s) => s.id === g.shiftId) : undefined;
          if (direct) { matchedShift.set(g, direct); usedIds.add(direct.id); }
        });
        visibleGroups.forEach((g) => {
          if (matchedShift.has(g) || userSched.length === 0) return;
          const inMins = minsOfDay(g.clockIn.punch_time);
          const pool = userSched.some((s) => !usedIds.has(s.id)) ? userSched.filter((s) => !usedIds.has(s.id)) : userSched;
          const best = pool.reduce((a, b) =>
            Math.abs(startMins(b.start_time) - inMins) < Math.abs(startMins(a.start_time) - inMins) ? b : a);
          matchedShift.set(g, best);
          usedIds.add(best.id);
        });

        visibleGroups.forEach((chosen) => {

        // STEP 3: Compute hours, with sanity cap on stale "active" shifts.
        const profile = profileMap.get(userId) || profiles.find((p) => p.id === userId);
        const clockOutTime = chosen.clockOut?.punch_time || null;
        const isClockedIn = !chosen.clockOut;
        const isOnBreak = !!(chosen.breakStart && !chosen.breakEnd);
        const clockInMs = new Date(chosen.clockIn.punch_time).getTime();
        const endTime = clockOutTime ? new Date(clockOutTime).getTime() : Date.now();

        // Deduct unpaid (meal) break time
        let breakDeductionMs = 0;
        if (chosen.breakStart?.punch_time) {
          const notes = chosen.breakStart.notes || '';
          const isUnpaidBreak =
            notes.includes('30') ||
            notes.toLowerCase().includes('unpaid') ||
            notes.toLowerCase().includes('meal');
          if (isUnpaidBreak) {
            const breakStartMs = new Date(chosen.breakStart.punch_time).getTime();
            const breakEndMs = chosen.breakEnd?.punch_time
              ? new Date(chosen.breakEnd.punch_time).getTime()
              : isOnBreak
              ? Date.now()
              : breakStartMs + 30 * 60000;
            breakDeductionMs = breakEndMs - breakStartMs;
          }
        }
        const rawHours = Math.max(0, (endTime - clockInMs - breakDeductionMs) / 3600000);

        // Sanity guard: if shift is "active" but spans more than 16 hours, it's a stale
        // orphaned punch from a prior day (e.g., someone forgot to clock out long ago).
        // Skip rendering rather than showing 79h on the card.
        if (isClockedIn && rawHours > MAX_REASONABLE_SHIFT_HOURS) {
          return;
        }
        const hoursWorked = rawHours;

        const scheduledShift = matchedShift.get(chosen) ?? null;
        const createdByOther = chosen.clockIn.created_by && chosen.clockIn.created_by !== userId;
        const createdByName = createdByOther
          ? creatorMap.get(chosen.clockIn.created_by!) || null
          : null;

        punchSummaries.push({
          id: chosen.clockIn.id,
          user_id: userId,
          clockInTime: chosen.clockIn.punch_time,
          clockOutTime,
          breakStartTime: chosen.breakStart?.punch_time || null,
          breakEndTime: chosen.breakEnd?.punch_time || null,
          breakType: chosen.breakStart?.notes || null,
          isActive: isClockedIn,
          isOnBreak,
          profile: profile || { id: userId, full_name: 'Unknown', nickname: null, profile_photo_url: null },
          hoursWorked,
          createdByName,
          shiftId: scheduledShift?.id ?? chosen.shiftId ?? null,
          scheduledShift: scheduledShift
            ? {
                id: scheduledShift.id,
                start_time: scheduledShift.start_time,
                end_time: scheduledShift.end_time,
                day_of_week: scheduledShift.day_of_week,
                shift_date: scheduledShift.shift_date,
                is_phantom: scheduledShift.is_phantom,
              }
            : null,
        });
        });
      });

      // Filter using the Business Date standard: every punch is attributed to exactly ONE
      // business day (open → next-day cutoff = close + 3h). This prevents overnight shifts
      // from appearing on both the day they started and the day they ended.
      const filteredPunches = punchSummaries.filter((punch) => {
        const businessDate = getBusinessDateForTimestamp(punch.clockInTime, timezone, closeTime);
        return businessDate === punchDateStr;
      });
      
      // Sort: active first, then by clock-in time
      filteredPunches.sort((a, b) => {
        if (a.isActive && !b.isActive) return -1;
        if (!a.isActive && b.isActive) return 1;
        return new Date(a.clockInTime).getTime() - new Date(b.clockInTime).getTime();
      });
      
      return filteredPunches;
    },
    enabled: !!currentLocation?.id && !!timezone && !!punchDateStr,
    staleTime: 30 * 1000,
    // Only auto-refetch for today
    refetchInterval: punchDateStr === todayStr ? 60 * 1000 : false,
  });

  // Coming back to the window/app reloads clocked-in status right away.
  usePunchViewsRefresh(() => { refetchPunches(); }, !!punchDateStr);

  // Stores whose labor comes from Toast: Toast owns punches, so hide Quick Punch / punch edits.
  const { data: laborSource } = useQuery({
    queryKey: ['labor-source-for', currentLocation?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('labor_source_for', { _location_id: currentLocation!.id });
      if (error) throw error;
      return data as string;
    },
    enabled: !!currentLocation?.id,
    staleTime: 10 * 60 * 1000,
  });
  const isToastLaborStore = laborSource === 'toast';
  const toastFresh = useToastFreshness(isToastLaborStore ? currentLocation?.id : null);

  // ── Read-only Toast punches (Coop's: Toast owns the punches) ──
  const { data: toastShifts = [] } = useToastShifts(currentLocation?.id, punchDateStr, {
    refetchMs: punchDateStr === todayStr ? 60 * 1000 : undefined,
  });

  // Tick every minute so open Toast shifts count up live on the cards.
  const [toastNow, setToastNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setToastNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  // Map Toast rows into the same DayPunch shape the punch pipeline renders.
  const toastPunches: DayPunch[] = useMemo(() => (toastShifts as ToastShiftRow[]).map((s) => {
    const breaks = Array.isArray(s.breaks) ? s.breaks : [];
    const openBreak = s.status === 'IN_PROGRESS'
      ? (breaks.find((b) => b.start && !b.end) ?? null)
      : null;
    // Toast reports 0 payable hours until clock-out, so open shifts count live:
    // elapsed since clock-in minus finished unpaid breaks and any break in progress.
    let hoursWorked = (s.payable_seconds || 0) / 3600;
    if (!s.out_time && s.in_time) {
      const inMs = new Date(s.in_time).getTime();
      const openBreakMs = openBreak?.start ? Math.max(0, toastNow - new Date(openBreak.start).getTime()) : 0;
      const liveMs = toastNow - inMs - (s.unpaid_break_seconds || 0) * 1000 - openBreakMs;
      hoursWorked = Math.max(hoursWorked, liveMs / 3600000);
    }
    return {
      id: `toast-${s.id}`,
      user_id: s.croo_user_id || s.toast_user_id || s.id,
      clockInTime: s.in_time,
      clockOutTime: s.out_time,
      breakStartTime: openBreak?.start ?? null,
      breakEndTime: openBreak?.end ?? null,
      breakType: null,
      isActive: s.status === 'IN_PROGRESS',
      isOnBreak: !!openBreak,
      profile: { id: s.toast_user_id || s.id, full_name: s.employee_name, nickname: null, profile_photo_url: null },
      hoursWorked,
      createdByName: null,
      scheduledShift: null,
      shiftId: null,
      isToast: true,
      isLinked: !!s.croo_user_id,
    };
  }), [toastShifts, toastNow]);

  const allDayPunches = useMemo(() => [...dayPunches, ...toastPunches], [dayPunches, toastPunches]);


  // Day Insights data now lives in DayInsightsBar, which mirrors the desktop
  // Week Insights resolution exactly (sales + labor per phase of the day).



  // Get week label relative to current week (using timezone-aware calculation)
  const getWeekLabel = useCallback(() => {
    // Use timezone-aware "today" to determine "this week"
    const todayStr = timezone ? getTodayInTimezone(timezone) : null;
    let thisWeekStart: Date;
    
    if (todayStr) {
      const [y, m, d] = todayStr.split('-').map(Number);
      thisWeekStart = startOfWeek(new Date(y, m - 1, d), { weekStartsOn: 1 });
    } else {
      thisWeekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
    }
    
    if (isSameWeek(currentWeekStart, thisWeekStart, { weekStartsOn: 1 })) {
      return { label: "Current Week", variant: "default" as const };
    }
    
    const lastWeekStart = subWeeks(thisWeekStart, 1);
    if (isSameWeek(currentWeekStart, lastWeekStart, { weekStartsOn: 1 })) {
      return { label: "Last Week", variant: "secondary" as const };
    }
    
    const nextWeekStart = addWeeks(thisWeekStart, 1);
    if (isSameWeek(currentWeekStart, nextWeekStart, { weekStartsOn: 1 })) {
      return { label: "Next Week", variant: "outline" as const };
    }
    
    const diffTime = currentWeekStart.getTime() - thisWeekStart.getTime();
    const diffWeeks = Math.round(diffTime / (7 * 24 * 60 * 60 * 1000));
    
    if (diffWeeks < 0) {
      return { label: `${Math.abs(diffWeeks)} Weeks Ago`, variant: "secondary" as const };
    } else {
      return { label: `${diffWeeks} Weeks Ahead`, variant: "outline" as const };
    }
  }, [currentWeekStart, timezone]);

  // Persist selected tab across re-mounts
  useEffect(() => {
    sessionStorage.setItem('mobileScheduleTab', activeTab);
  }, [activeTab]);

  const handlePreviousWeek = () => {
    const newWeekStart = subWeeks(currentWeekStart, 1);
    onWeekChange?.(newWeekStart);
    setSelectedDate(newWeekStart);
    setActiveTab('schedule');
  };

  const handleNextWeek = () => {
    const newWeekStart = addWeeks(currentWeekStart, 1);
    onWeekChange?.(newWeekStart);
    setSelectedDate(newWeekStart);
    setActiveTab('schedule');
  };

  // Get shifts and events for selected day
  // Use shift_date as source of truth (matches EmployeeRow.tsx fix)
  const selectedDateStr = format(selectedDate, 'yyyy-MM-dd');
  const isSelectedDateToday = selectedDateStr === todayStr;

  // Duo: the orb carries these actions (same rules as the split button).
  useEffect(() => {
    if (!document.documentElement.classList.contains('duo') || !canEditSchedule) return;
    const list: DuoPageAction[] = [];
    if (!isToastLaborStore && canEditPunches) list.push({ label: 'Punch', icon: ClockIcon, run: () => setQuickPunchOpen(true), disabled: !isSelectedDateToday });
    if (scheduleId || ensureScheduleId) list.push({ label: 'New Shift', icon: CalendarPlusIcon, run: () => { setAddSheetTab('shift'); setAddSheetLockTab(true); setAddSheetWeekOverride(null); setAddSheetOpen(true); } });
    list.push({ label: 'Build Week', icon: LayoutGridIcon, run: () => setBuildWizardOpen(true) });
    if (scheduleId || ensureScheduleId) list.push({ label: 'New Event', icon: CalendarDaysIcon, run: () => setEventDialogOpen(true) });
    if (onSharePdf) list.push({ label: 'Share PDF', icon: FileDownIcon, run: () => onSharePdf(), disabled: !isPublished });
    setDuoPageActions('schedule-mobile', list);
    return () => clearDuoPageActions('schedule-mobile');
  }, [canEditSchedule, canEditPunches, isToastLaborStore, isSelectedDateToday, scheduleId, ensureScheduleId, isPublished, onSharePdf]);
  const isPastDate = selectedDateStr && todayStr && selectedDateStr < todayStr;




  if (import.meta.env.DEV) {
    console.info('[MobileScheduleView]', {
      selectedDateStr,
      isPublished,
      scheduleVisibilityLoading,
      canSeeFullSchedule,
      isAdmin,
      isManager,
      userId: user?.id,
      shiftsCount: shifts.length,
    });
  }
  
  // Admins/managers see all shifts, team members see all if canSeeFullSchedule, otherwise only their own shifts
  // While loading visibility permission, show only user's own shifts to be safe
  const dayShifts = shifts.filter(s => {
    // Use shift_date instead of day_of_week to prevent week navigation bugs
    if (s.shift_date !== selectedDateStr || !s.user_id) return false;
    
    // Admins/managers always see everything (including unpublished)
    if (canEditSchedule) return true;
    
    // For non-admin/manager: only show published shifts
    if (!isPublished) return false;
    
    // While loading visibility permission, default to showing only own shifts
    if (scheduleVisibilityLoading) return s.user_id === user?.id;
    
    // If they can see full schedule (shift managers OR team members with permission), show all
    if (canSeeFullSchedule) return true;
    
    // Otherwise, team members only see their own shifts
    return s.user_id === user?.id;
  });
  const dayEvents = filterEventsByRole(
    events.filter(e => {
      if (e.days_of_week && e.days_of_week.length > 0) {
        return e.days_of_week.includes(selectedDayOfWeek);
      }
      return e.day_of_week === selectedDayOfWeek;
    }),
    role
  );

  // My Week: only the logged-in user's own shifts across the Mon-Sun week.
  // Same published rule as dayShifts: non-managers see nothing until the week is published.
  const weekStartStr = format(currentWeekStart, 'yyyy-MM-dd');
  const weekEndStr = format(addDays(currentWeekStart, 6), 'yyyy-MM-dd');
  const myWeekShifts = shifts.filter(s => {
    if (!user?.id || s.user_id !== user.id) return false;
    if (!s.shift_date || s.shift_date < weekStartStr || s.shift_date > weekEndStr) return false;
    if (!canEditSchedule && !isPublished) return false;
    return true;
  });
  const myWeekProfile = profiles.find(p => p.id === user?.id) ?? null;
  const myWeekLabel = `My Week · ${formatMyWeekRange(currentWeekStart)}`;
  const myWeekToggleLabel = isMyWeek ? 'Showing My Week. Tap to show Day view' : 'Showing Day view. Tap to show My Week';
  const renderMyWeek = () => (
    <MobileMyWeekList
      weekStart={currentWeekStart}
      shifts={myWeekShifts}
      todayStr={todayStr}
      profile={myWeekProfile}
      getShiftLabel={getShiftLabel}
      isShiftPublished={isShiftPublished}
      canOfferUp={(shift) => !canEditSchedule && shift.user_id === user?.id}
      onOfferUp={(shift) => {
        setSelectedShiftForOffer(shift);
        setOfferDialogOpen(true);
      }}
      onShiftClick={canEditSchedule ? (shift) => {
        setSelectedShift(shift);
        setShiftDialogOpen(true);
      } : undefined}
    />
  );

  const getProfileForShift = (shift: Shift) => {
    return profiles.find(p => p.id === shift.user_id);
  };

  const getShiftLabel = (shift: Shift) => {
    const position = shift.template?.position || null;
    if (!position) return null;
    // Remove time information if present (e.g., "Opening Manager 9:00 AM" → "Opening Manager")
    return position.replace(/\s*\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?$/i, '').trim();
  };

  const handlePrintDayTimeline = () => {
    exportDayTimelineToPrint({
      locationName: currentLocation?.name || 'Location',
      date: selectedDate,
      stations: useStationGrouping ? stations : undefined,
      profiles: profiles.map((p: any) => ({ id: p.id, full_name: p.full_name, role: p.role })),
      shifts: dayShifts.map((s: any) => ({
        id: s.id,
        user_id: s.user_id,
        start_time: s.start_time,
        end_time: s.end_time,
        template_name: s.template?.template_name ?? null,
        template_color: s.template?.color ?? null,
        position: s.template?.position ?? null,
        breaks: s.breaks,
        station_id: effectiveStationId(s),
      })),
      breakCoverageEnabled: !!locationSettings?.break_coverage_enabled,
    });
  };


  // Determine if a shift is published (same logic as desktop EmployeeRow)
  const isShiftPublished = (shift: Shift): boolean => {
    // If schedule was never published, all shifts are drafts
    if (!isPublished) return false;
    
    // If no snapshot exists, consider all shifts published
    if (!publishedSnapshot || publishedSnapshot.length === 0) return true;
    
    // Check if shift exists in snapshot
    const snapshotShift = publishedSnapshot.find((s: any) => s.id === shift.id);
    
    // New shift after publish = draft
    if (!snapshotShift) return false;
    
    // Check if shift was modified since last publish
    const isModified = (
      snapshotShift.user_id !== shift.user_id ||
      snapshotShift.start_time !== shift.start_time ||
      snapshotShift.end_time !== shift.end_time ||
      snapshotShift.template_id !== shift.template_id ||
      snapshotShift.shift_date !== shift.shift_date ||
      snapshotShift.day_of_week !== shift.day_of_week
    );
    
    return !isModified;
  };


  // Count unique employees scheduled (only those with valid profiles)
  const shiftsWithProfiles = dayShifts.filter(s => profiles.some(p => p.id === s.user_id));
  const uniqueEmployeesScheduled = new Set(shiftsWithProfiles.map(s => s.user_id)).size;

  // Content for Schedule tab
  const selectedClosedReason = closureReason(format(selectedDate, 'yyyy-MM-dd'), storeClosures);
  const renderScheduleContent = () => (
    <div>
      <PageTitle color="teal" duoSlot="right">Schedule</PageTitle>
      {/* Week Header - Centered with week label */}
      <div className="flex flex-col items-center gap-0.5">
        <DateNavigator
          onPrev={handlePreviousWeek}
          onNext={handleNextWeek}
          label={isMyWeek ? myWeekLabel : `${format(currentWeekStart, 'MMM d')} - ${format(addDays(currentWeekStart, 6), 'MMM d, yyyy')}`}
          onLabelClick={toggleScheduleViewMode}
          labelAriaLabel={myWeekToggleLabel}
        />
        <Badge variant={getWeekLabel().variant} className="text-xs">
          {getWeekLabel().label}
        </Badge>
      </div>

      {isMyWeek ? renderMyWeek() : (
      <>
      {/* Week Calendar - Compact pill-style selector */}
      <div className="bg-muted rounded-xl p-1 flex items-center justify-around border border-border/40 overflow-hidden">
        {weekDays.map((day, index) => {
          const isSelected = isSameDay(day, selectedDate);
          const isToday = isSameDay(day, new Date());
          const closedReason = closureReason(format(day, 'yyyy-MM-dd'), storeClosures);
          
          return (
            <button
              key={index}
              onClick={() => setSelectedDate(day)}
              title={closedReason ? `Closed · ${closedReason}` : undefined}
              data-closed={closedReason ? 'true' : undefined}
              className={`flex flex-col items-center flex-1 py-0.5 rounded-lg transition-all ${
                isSelected
                  ? 'bg-primary text-primary-foreground shadow-md'
                  : isToday
                    ? 'bg-primary/20 text-primary font-medium'
                    : closedReason
                      ? 'bg-background/40 text-muted-foreground/50'
                      : 'text-muted-foreground hover:bg-background/80 hover:text-foreground'
              }`}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wide">
                {format(day, 'EEE').slice(0, 3)}
              </span>
              <span className={`text-sm font-bold leading-tight ${isToday && !isSelected ? '' : ''}`}>
                {format(day, 'd')}
              </span>
            </button>
          );
        })}
      </div>

      {selectedClosedReason && (
        <div className="mt-2 rounded-lg bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground" data-testid="mobile-closed-day">
          Store closed{selectedClosedReason !== STORE_CLOSED_LABEL ? ` · ${selectedClosedReason}` : ''} — you can still add shifts and punches.
        </div>
      )}

      {/* Events for selected day — collapsible teal section.
          mt-2 keeps the teal bar off the week strip above it. */}
      {dayEvents.length > 0 && (
        <div className="mt-2">
          <EventsSection
            events={dayEvents}
            storageKey="croo:schedule:events-collapsed"
            nowHHMM={isSelectedDateToday && timezone ? new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()) : null}
            dayWord={isSelectedDateToday ? 'today' : 'this day'}
            onSelect={(e) => setPreviewEvent(e)}
          />
        </div>
      )}

      {/* Shifts for selected day */}
      <div className="mt-2 space-y-2">
        {canEditSchedule && <ScheduleApprovalBanner approval={approval} isPublished={isPublished} onChanged={onApprovalChanged} />}
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {uniqueEmployeesScheduled} Scheduled
          </h4>
        </div>

        {isLoading && shifts.length === 0 ? (
          // Skeleton loading state - show 4 placeholder cards
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex rounded-lg bg-card border border-border/30 shadow-[0_1px_3px_rgba(0,0,0,0.08)] overflow-hidden animate-pulse">
                <div className="w-1 bg-muted" />
                <div className="flex-1 p-3 space-y-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-muted" />
                    <div className="flex-1 space-y-1">
                      <div className="h-4 bg-muted rounded w-24" />
                      <div className="h-3 bg-muted rounded w-16" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : dayShifts.length === 0 ? (
          <Card className="p-6 text-center text-muted-foreground">
            <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">No shifts scheduled</p>
          </Card>
        ) : (
          <div className="space-y-2">
            {dayShifts
              .sort((a, b) => a.start_time.localeCompare(b.start_time))
              .map(shift => {
                const profile = getProfileForShift(shift);
                if (!profile) return null;
                
                const shiftLabel = getShiftLabel(shift);
                const shiftPublished = isShiftPublished(shift);
                
                return (
                  <MobileShiftCard
                    key={shift.id}
                    name={getDisplayName(profile.full_name, (profile as any).nickname)}
                    avatarUrl={profile.profile_photo_url}
                    startTime={shift.start_time}
                    endTime={shift.end_time}
                    accentColor={shift.template?.color}
                    isPublished={shiftPublished}
                    positionLabel={shiftLabel}
                    positionColor={shift.template?.color}
                    onClick={() => {
                      if (canEditSchedule) {
                        setSelectedShift(shift);
                        setShiftDialogOpen(true);
                      }
                    }}
                    actionButton={!canEditSchedule && shift.user_id === user?.id ? (
                      <Button size="xs"
                        variant="outline"
                        className="text-xs px-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedShiftForOffer(shift);
                          setOfferDialogOpen(true);
                        }}
                      >
                        Offer Up
                      </Button>
                    ) : undefined}
                  />
                );
              })}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-background -mx-[max(1rem,env(safe-area-inset-left))]">
      {/* Admin/Manager view */}
      {canEditSchedule ? (
        (
          /* V2: Combined single-scroll view — no tabs */
          <div className="flex flex-col h-full">
            <div className="flex-1 overflow-auto px-[max(1rem,env(safe-area-inset-left))] pt-0 pb-3">
              {/* Date header */}
              <PageTitle color="teal" duoSlot="right" status={isSelectedDateToday ? (() => {
                  const n = allDayPunches.filter(p => p.isActive).length;
                  return { text: n ? `${n} ON THE CLOCK` : 'NO ONE ON THE CLOCK' };
                })() : undefined} action={
                  <div className="duo-sched-split"><ScheduleActionSplitButton
                    isToastLaborStore={isToastLaborStore || !canEditPunches}
                    isToday={isSelectedDateToday}
                    hasSchedule={!!scheduleId || (canEditSchedule && !!ensureScheduleId)}
                    isPublished={isPublished}
                    onQuickPunch={() => setQuickPunchOpen(true)}
                    onNewShift={() => {
                      setAddSheetTab('shift');
                      setAddSheetLockTab(true);
                      setAddSheetWeekOverride(null);
                      setAddSheetOpen(true);
                    }}
                    onBuildWeek={() => setBuildWizardOpen(true)}
                    onNewEvent={() => setEventDialogOpen(true)}
                    onSharePdf={onSharePdf}
                  /></div>
              }>
                Schedule
              </PageTitle>
              <div className="flex items-center justify-center mb-3 duo-sched-datenav">
                <DateNavigator
                  variant="card"
                  className="w-full"
                  onPrev={handlePreviousWeek}
                  onNext={handleNextWeek}
                  label={isMyWeek ? myWeekLabel : `${format(selectedDate, 'EEEE, MMMM d')}`}
                  onLabelClick={toggleScheduleViewMode}
                  labelAriaLabel={myWeekToggleLabel}
                />
              </div>

              {isMyWeek ? (
                <>
                  <div className="flex justify-center mt-1">
                    <Badge variant={getWeekLabel().variant} className="text-xs" data-testid="mobile-my-week-badge">
                      {getWeekLabel().label}
                    </Badge>
                  </div>
                  {renderMyWeek()}
                </>
              ) : (
              <>
              {/* Week Calendar Strip */}
              <div className="bg-muted rounded-xl p-[3px] flex items-center justify-around border border-border/40 overflow-hidden">
                {weekDays.map((day, index) => {
                  const isSelected = isSameDay(day, selectedDate);
                  const isDayToday = isSameDay(day, new Date());
                  return (
                    <button
                      key={index}
                      onClick={() => setSelectedDate(day)}
                      className={`flex flex-col items-center flex-1 py-0 gap-0 rounded-lg transition-all ${
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-md'
                          : isDayToday
                            ? 'bg-primary/20 text-primary font-medium'
                            : 'text-muted-foreground hover:bg-background/80 hover:text-foreground'
                      }`}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wide leading-[14px]">
                        {format(day, 'EEE').slice(0, 3)}
                      </span>
                      <span className="text-sm font-bold leading-[18px]">
                        {format(day, 'd')}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Events — collapsible teal section (quick tasks live on the Dash only).
                  mt-2 keeps the teal bar off the week strip above it. */}
              {dayEvents.length > 0 && (
                <div className="mt-2">
                  <EventsSection
                    events={dayEvents}
                    storageKey="croo:schedule:events-collapsed"
                    nowHHMM={isSelectedDateToday && timezone ? new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()) : null}
                    dayWord={isSelectedDateToday ? 'today' : 'this day'}
                    onSelect={(e) => setPreviewEvent(e)}
                  />
                </div>
              )}

              {/* 5. TODAY: NOW + LATER sections with punch tracking */}
              {isSelectedDateToday ? ((() => {
                const activePunches = allDayPunches.filter(p => p.isActive && !p.isOnBreak);
                const onBreakPunches = allDayPunches.filter(p => p.isOnBreak);
                const completedPunches = allDayPunches.filter(p => !p.isActive);
                const totalScheduled = allDayPunches.length;

                return (
                  <>

                    {/* NOW header — always rendered so LIVE status has a home */}
                    <div className="mt-2 space-y-1.5">
                      <h4 className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5">
                        <Circle className={`h-2 w-2 ${activePunches.length > 0 ? 'fill-green-500 text-green-500' : 'fill-muted-foreground text-muted-foreground'}`} />
                        <span className={activePunches.length > 0 ? 'text-green-600' : 'text-muted-foreground'}>Now</span>
                        {(activePunches.length > 0 || onBreakPunches.length > 0) ? (
                          <>
                            <span className="text-muted-foreground mx-0.5">·</span>
                            <span className="text-green-600">{activePunches.length} Active</span>
                            {onBreakPunches.length > 0 && (
                              <>
                                <span className="text-muted-foreground mx-0.5">·</span>
                                <span className="text-amber-600">{onBreakPunches.length} Break</span>
                              </>
                            )}
                            <span className="text-muted-foreground mx-0.5">·</span>
                            <span className="text-muted-foreground">{totalScheduled} Total</span>
                          </>
                        ) : isToastLaborStore && toastFresh.isDelayed ? (
                          <span className="text-amber-600 font-normal normal-case tracking-normal">— Toast data delayed{toastFresh.lastLabel ? `, last update ${toastFresh.lastLabel}` : ''}</span>
                        ) : (
                          <span className="text-muted-foreground font-normal normal-case tracking-normal">— no one clocked in</span>
                        )}
                        {canEditSchedule && scheduleId && (
                          <div className="ml-auto">
                            {!isPublished ? (
                              <SchedulePostButton size="sm" className="h-6 px-2.5 text-[10px]" approval={approval} onPost={onGoLive} isPublishing={isPublishing} onChanged={onApprovalChanged} compact />
                            ) : hasPendingChanges ? (
                              <button
                                type="button"
                                onClick={onSendUpdate}
                                disabled={isPublishing}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-yellow-400 border border-yellow-400 active:scale-95 transition"
                              >
                                <span className="relative flex h-2 w-2">
                                  <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-yellow-800 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-800"></span>
                                </span>
                                <span className="text-[10px] font-semibold text-yellow-950 uppercase tracking-wide">Update</span>
                              </button>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-green-600">
                                <LiveDot className="bg-green-200" />
                                <span className="text-[10px] font-semibold text-white uppercase tracking-wide">Live</span>
                              </div>
                            )}
                          </div>
                        )}
                      </h4>
                      {[...activePunches, ...onBreakPunches].map(punch => (
                        <MobileShiftCard
                          key={punch.id}
                          name={getDisplayName(punch.profile.full_name, punch.profile.nickname)}
                          avatarUrl={punch.profile.profile_photo_url}
                          startTime={punch.scheduledShift?.start_time || '00:00'}
                          endTime={punch.scheduledShift?.end_time || '00:00'}
                          statusIndicator={punch.isOnBreak ? 'break' : 'active'}
                          scheduledStart={punch.scheduledShift?.start_time}
                          scheduledEnd={punch.scheduledShift?.end_time}
                          isPhantom={punch.scheduledShift?.is_phantom}
                          clockInTime={punch.clockInTime}
                          clockOutTime={punch.clockOutTime}
                          breakStartTime={punch.breakStartTime}
                          breakEndTime={punch.breakEndTime}
                          hoursWorked={punch.hoursWorked}
                          createdByName={punch.createdByName}
                          timezone={timezone}
                          formatTimeDisplay={formatTimeDisplay}
                          showBreakIndicator={false}
                          posIcon={punch.isToast ? 'toast' : null}
                          isLinked={punch.isLinked}
                          onClick={() => {
                            if (punch.isToast) return; // Toast punches are read-only
                            const today = getTodayInTimezone(timezone);
                            setSelectedPunch({
                              userId: punch.user_id,
                              userName: getDisplayName(punch.profile.full_name, punch.profile.nickname),
                              userPhoto: punch.profile.profile_photo_url,
                              punchDate: today,
                              clockInId: punch.id,
                            });
                            setEditPunchOpen(true);
                          }}
                        />
                      ))}
                    </div>

                    {/* LATER section — upcoming scheduled shifts not yet punched in */}
                    {(() => {
                      // Hide a scheduled shift only when a card covers that specific shift.
                      const coveredShiftIds = new Set<string>();
                      const dayShiftIds = new Set(dayShifts.map(s => s.id));
                      const unmatched: DayPunch[] = [];
                      allDayPunches.forEach(p => {
                        const sid = p.scheduledShift?.id ?? p.shiftId ?? null;
                        if (sid && dayShiftIds.has(sid)) coveredShiftIds.add(sid);
                        else unmatched.push(p);
                      });
                      unmatched.forEach(p => {
                        const open = dayShifts.filter(s => s.user_id === p.user_id && !coveredShiftIds.has(s.id));
                        if (open.length === 0) return;
                        const d = new Date(p.clockInTime);
                        const [ih, im] = d.toLocaleTimeString('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
                        const inMins = (ih % 24) * 60 + im;
                        const sm = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
                        const best = open.reduce((a, b) => Math.abs(sm(b.start_time) - inMins) < Math.abs(sm(a.start_time) - inMins) ? b : a);
                        coveredShiftIds.add(best.id);
                      });
                      const laterShifts = dayShifts
                        .filter(shift => {
                          const profile = getProfileForShift(shift);
                          if (!profile) return false;
                          return !coveredShiftIds.has(shift.id);
                        })
                        .sort((a, b) => a.start_time.localeCompare(b.start_time));

                      const showLaterSection = laterShifts.length > 0 || (activePunches.length === 0 && onBreakPunches.length === 0 && completedPunches.length === 0);

                      return showLaterSection ? (
                        <div className="space-y-1.5">
                          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                            Later
                          </h4>


                          {loadingActive ? (
                            <div className="text-center py-8 text-muted-foreground">Loading...</div>
                          ) : (
                            renderMaybeStationGrouped(
                              laterShifts,
                              (shift) => shift as StationResolvable,
                              (shift) => {
                                const profile = getProfileForShift(shift);
                                if (!profile) return null;
                                const shiftLabel = getShiftLabel(shift);
                                return (
                                  <MobileShiftCard
                                    name={getDisplayName(profile.full_name, (profile as any).nickname)}
                                    avatarUrl={profile.profile_photo_url}
                                    startTime={shift.start_time}
                                    endTime={shift.end_time}
                                    accentColor={shift.template?.color}
                                    isPublished={isShiftPublished(shift)}
                                    positionLabel={shiftLabel}
                                    positionColor={shift.template?.color}
                                    onClick={() => {
                                      if (canEditSchedule) {
                                        setSelectedShift(shift);
                                        setShiftDialogOpen(true);
                                      }
                                    }}
                                  />
                                );
                              },
                              (shift) => shift.id,
                            )
                          )}
                        </div>
                      ) : null;
                    })()}

                    {/* COMPLETED section — finished punches */}
                    {completedPunches.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                          {`Completed (${completedPunches.length})`}
                        </h4>

                        {renderMaybeStationGrouped(
                          completedPunches,
                          (punch) => shiftForPunch(punch),
                          (punch) => (
                            <MobileShiftCard
                              name={getDisplayName(punch.profile.full_name, punch.profile.nickname)}
                              avatarUrl={punch.profile.profile_photo_url}
                              startTime={punch.scheduledShift?.start_time || '00:00'}
                              endTime={punch.scheduledShift?.end_time || '00:00'}
                              statusIndicator="none"
                              scheduledStart={punch.scheduledShift?.start_time}
                              scheduledEnd={punch.scheduledShift?.end_time}
                              isPhantom={punch.scheduledShift?.is_phantom}
                              clockInTime={punch.clockInTime}
                              clockOutTime={punch.clockOutTime}
                              breakStartTime={punch.breakStartTime}
                              breakEndTime={punch.breakEndTime}
                              hoursWorked={punch.hoursWorked}
                              createdByName={punch.createdByName}
                              timezone={timezone}
                              formatTimeDisplay={formatTimeDisplay}
                              showBreakIndicator={false}
                              posIcon={punch.isToast ? 'toast' : null}
                              isLinked={punch.isLinked}
                              onClick={() => {
                                if (punch.isToast) return; // Toast punches are read-only
                                const today = getTodayInTimezone(timezone);
                                setSelectedPunch({
                                  userId: punch.user_id,
                                  userName: getDisplayName(punch.profile.full_name, punch.profile.nickname),
                                  userPhoto: punch.profile.profile_photo_url,
                                  punchDate: today,
                                  clockInId: punch.id,
                                });
                                setEditPunchOpen(true);
                              }}
                            />
                          ),
                          (punch) => punch.id,
                        )}
                      </div>
                    )}


                    {/* Day Insights now renders once for every day below */}
                  </>
                );
              })()) : isPastDate && allDayPunches.length > 0 ? (
                /* Past days with punch data — show completed-style cards */
                <div className="mt-2 space-y-1.5">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    {`Completed (${allDayPunches.length})`}
                    <div className="flex items-center gap-1 ml-auto">
                    </div>
                  </h4>
                  {renderMaybeStationGrouped(
                    allDayPunches,
                    (punch) => shiftForPunch(punch),
                    (punch) => (
                      <MobileShiftCard
                        name={getDisplayName(punch.profile.full_name, punch.profile.nickname)}
                        avatarUrl={punch.profile.profile_photo_url}
                        startTime={punch.scheduledShift?.start_time || '00:00'}
                        endTime={punch.scheduledShift?.end_time || '00:00'}
                        statusIndicator="none"
                        scheduledStart={punch.scheduledShift?.start_time}
                        scheduledEnd={punch.scheduledShift?.end_time}
                        isPhantom={punch.scheduledShift?.is_phantom}
                        clockInTime={punch.clockInTime}
                        clockOutTime={punch.clockOutTime}
                        breakStartTime={punch.breakStartTime}
                        breakEndTime={punch.breakEndTime}
                        hoursWorked={punch.hoursWorked}
                        createdByName={punch.createdByName}
                        timezone={timezone}
                        formatTimeDisplay={formatTimeDisplay}
                        showBreakIndicator={false}
                        posIcon={punch.isToast ? 'toast' : null}
                        isLinked={punch.isLinked}
                        onClick={() => {
                          if (punch.isToast) return; // Toast punches are read-only
                          setSelectedPunch({
                            userId: punch.user_id,
                            userName: getDisplayName(punch.profile.full_name, punch.profile.nickname),
                            userPhoto: punch.profile.profile_photo_url,
                            punchDate: selectedDateStr,
                            clockInId: punch.id,
                          });
                          setEditPunchOpen(true);
                        }}
                      />
                    ),
                    (punch) => punch.id,
                  )}
                </div>
              ) : (
                /* Future days or past without punches — show all scheduled shifts */
                <div className="mt-2 space-y-1.5">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    Scheduled
                    <span className="text-muted-foreground">({dayShifts.filter(s => getProfileForShift(s)).length})</span>
                    <div className="flex items-center gap-1 ml-auto">
                      {canEditSchedule && scheduleId && (
                        <>
                          {!isPublished ? (
                            <SchedulePostButton size="sm" className="h-7 px-3 text-xs" approval={approval} onPost={onGoLive} isPublishing={isPublishing} onChanged={onApprovalChanged} compact />
                          ) : hasPendingChanges ? (
                            <Button
                              variant="outline"
                              size="xs"
                              className="px-2 border-yellow-400 bg-yellow-400 text-yellow-950 hover:bg-yellow-500 hover:text-yellow-950"
                              onClick={onSendUpdate}
                              disabled={isPublishing}
                            >
                              {isPublishing ? (
                                <><RefreshCw className="h-3 w-3 mr-1 animate-spin" />Updating...</>
                              ) : (
                                <><RefreshCw className="h-3 w-3 mr-1" />Update</>
                              )}
                            </Button>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-green-600 rounded-md">
                              <LiveDot className="bg-green-200" />
                              <span className="text-[10px] font-semibold text-white uppercase tracking-wide">Live</span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </h4>

                  {dayShifts.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <Circle className="h-10 w-10 mx-auto mb-2 opacity-30" />
                      <p className="text-sm">No shifts scheduled</p>
                    </div>
                  ) : (
                    renderMaybeStationGrouped(
                      [...dayShifts].sort((a, b) => a.start_time.localeCompare(b.start_time)),
                      (shift) => shift as StationResolvable,
                      (shift) => {
                        const profile = getProfileForShift(shift);
                        if (!profile) return null;
                        const shiftLabel = getShiftLabel(shift);
                        return (
                          <MobileShiftCard
                            name={getDisplayName(profile.full_name, (profile as any).nickname)}
                            avatarUrl={profile.profile_photo_url}
                            startTime={shift.start_time}
                            endTime={shift.end_time}
                            accentColor={shift.template?.color}
                            isPublished={isShiftPublished(shift)}
                            positionLabel={shiftLabel}
                            positionColor={shift.template?.color}
                            onClick={() => {
                              if (canEditSchedule) {
                                setSelectedShift(shift);
                                setShiftDialogOpen(true);
                              }
                            }}
                          />
                        );
                      },
                      (shift) => shift.id,
                    )
                  )}
                </div>
              )}

              {/* Day Insights — same data + theme as the desktop Week Insights bar, one day at a time */}
              {selectedDateStr && todayStr && (
                <DayInsightsBar
                  locationId={currentLocation?.id}
                  timezone={timezone}
                  dateStr={selectedDateStr}
                  todayStr={todayStr}
                  dayIndex={selectedDayOfWeek}
                  scheduleId={scheduleId}
                  shifts={dayShifts as any}
                  weekShifts={shifts as any}
                  profiles={profiles as any}
                  canEdit={canEditSchedule}
                  weekStart={format(currentWeekStart, 'yyyy-MM-dd')}
                />
              )}
              </>
              )}
            </div>
          </div>
        )
      ) : (
        /* Non-admin view - schedule only */
        <div className="flex-1 overflow-auto p-2">
          {renderScheduleContent()}
        </div>
      )}

      <ShiftOfferDialog
        open={offerDialogOpen}
        onOpenChange={setOfferDialogOpen}
        shift={selectedShiftForOffer}
        onOfferCreated={() => {
          // Refresh shifts if needed
        }}
      />

      {shiftDialogOpen && (
        <Suspense fallback={null}>
          <MobileShiftDialog
            open={shiftDialogOpen}
            onOpenChange={(open) => {
              setShiftDialogOpen(open);
              if (!open) setIsCreatingShift(false);
            }}
            shift={selectedShift}
            profiles={profiles}
            isAdmin={canEditSchedule}
            isCreating={isCreatingShift}
            scheduleId={scheduleId}
            templates={templates}
            locationId={currentLocation?.id}
            currentWeekStart={currentWeekStart}
            onShiftUpdated={() => {
              onUpdate?.();
              setShiftDialogOpen(false);
              setIsCreatingShift(false);
            }}
          />
        </Suspense>
      )}

      {addSheetOpen && (
        <Suspense fallback={null}>
          <MobileAddScheduleSheet
            open={addSheetOpen}
            onOpenChange={(o) => {
              setAddSheetOpen(o);
              if (!o) {
                setAddSheetWeekOverride(null);
                setAddSheetTab('shift');
                setAddSheetLockTab(false);
              }
            }}
            weekStart={addSheetWeekOverride ?? currentWeekStart}
            profiles={profiles}
            templates={templates}
            scheduleId={scheduleId ?? null}
            locationId={currentLocation?.id}
            shifts={shifts}
            defaultDate={selectedDate}
            defaultTab={addSheetTab}
            lockTab={addSheetLockTab}
            locationSettings={locationSettings}
            availabilityRequests={availabilityRequests}
            lastWeekShifts={lastWeekShifts}
            onCreated={() => onUpdate?.()}
          />
        </Suspense>
      )}

      {buildWizardOpen && (
        <Suspense fallback={null}>
          <MobileBuildScheduleWizard
            open={buildWizardOpen}
            onOpenChange={setBuildWizardOpen}
            currentWeekStart={currentWeekStart}
            locationId={currentLocation?.id}
            profiles={profiles}
            onWeekChange={(ws) => onWeekChange?.(ws)}
            onCompleted={() => onUpdate?.()}
            onOpenWeekEditor={(ws) => {
              setAddSheetWeekOverride(ws);
              setAddSheetTab('employee');
              setAddSheetLockTab(false);
              setAddSheetOpen(true);
            }}
          />
        </Suspense>
      )}



      {canEditPunches && <QuickPunchDialog
        open={quickPunchOpen}
        onOpenChange={setQuickPunchOpen}
        profiles={profiles}
        selectedDate={selectedDate}
        onPunchCreated={() => {
          onUpdate?.();
          refetchPunches();
          invalidatePunchViews(queryClient);
        }}
      />}

      {canEditPunches && selectedPunch && currentLocation?.id && (
        <EditPunchDialog
          open={editPunchOpen}
          onOpenChange={setEditPunchOpen}
          userId={selectedPunch.userId}
          userName={selectedPunch.userName}
          userPhoto={selectedPunch.userPhoto}
          punchDate={selectedPunch.punchDate}
          clockInId={selectedPunch.clockInId}
          timezone={timezone}
          locationId={currentLocation.id}
          onPunchUpdated={() => {
            refetchPunches();
            invalidatePunchViews(queryClient);
            onUpdate?.();
          }}
        />
      )}

      {currentLocation?.id && (scheduleId || ensureScheduleId) && (
        <MobileEventDialog
          open={eventDialogOpen}
          onOpenChange={setEventDialogOpen}
          scheduleId={scheduleId ?? null}
          ensureScheduleId={ensureScheduleId}
          locationId={currentLocation.id}
          selectedDayOfWeek={selectedDayOfWeek}
          onEventCreated={() => {
            onUpdate?.();
          }}
        />
      )}

      {/* Event Preview Dialog */}
      {previewEvent && (
        <Dialog open={!!previewEvent} onOpenChange={(open) => { if (!open) setPreviewEvent(null); }}>
          <AppDialogContent className="sm:max-w-sm">
            <AppDialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <div
                  className="p-1.5 rounded-md"
                  style={{ backgroundColor: `${previewEvent.category?.color || '#8B5CF6'}20` }}
                >
                  <CalendarCheck className="h-4 w-4" style={{ color: previewEvent.category?.color || '#8B5CF6' }} />
                </div>
                {previewEvent.event_name}
              </DialogTitle>
            </AppDialogHeader>
            <AppDialogBody>
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                <span>{formatTime12Hour(previewEvent.event_time)}</span>
                {previewEvent.category?.name && (
                  <span
                    className="px-1.5 py-0.5 rounded text-xs"
                    style={{
                      backgroundColor: `${previewEvent.category.color || '#8B5CF6'}20`,
                      color: previewEvent.category.color || '#8B5CF6',
                    }}
                  >
                    {previewEvent.category.name}
                  </span>
                )}
              </div>
              {previewEvent.notes && (
                <p className="text-sm">{previewEvent.notes}</p>
              )}
              {previewEvent.is_recurring && (
                <p className="text-xs text-muted-foreground">Recurring event</p>
              )}
            </div>
            </AppDialogBody>
          </AppDialogContent>
        </Dialog>
      )}

    </div>
  );
}
