import { memo, useState, useMemo, useSyncExternalStore } from "react";
import { getDisplayName } from "@/utils/displayName";
import { useDroppable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ShiftCard } from "./ShiftCard";
import { HatchClock, SplitBlockedCell, timeOffHatch } from "./availabilityVisuals";
import { AvailabilityDetails, TimeOffRequestDetails } from "./BlockedDayDetails";
import { CrossLocationFlagBox, useCrossLocationFlagsContext } from "./CrossLocationFlag";
import { flagsForCell } from "@/hooks/useCrossLocationFlags";
import { scheduleBlockedLabel } from "@/lib/temporaryAvailability";
import { SmartTapPopover } from "./SmartTapPopover";
import { addDays, format } from "date-fns";
import { GripVertical, CakeSlice } from "lucide-react";
import { getTodayInPST } from "@/utils/dateUtils";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { useLocationWeeklyHours } from "@/hooks/useLocationWeeklyHours";
import { useScheduleLaborRules } from "@/hooks/useScheduleLaborRules";
import { paidShiftHours } from "@/utils/shiftUtils";
import { Popover, PopoverContent, PopoverTrigger, PopoverAnchor } from "@/components/ui/popover";
import { useUserRole, ROLE_DISPLAY_NAMES, type AppRole } from "@/hooks/useUserRole";
import { EmployeeHoursPopover, type StoreTotalRow } from "./EmployeeHoursPopover";
import { otherStoreWeekTotals, isGridShiftDraft, round1 } from "@/lib/scheduleStoreTotals";
import { HOURS_STATUS_TEXT_CLASS, hoursStatus, normalizeHours } from "@/lib/scheduleMinMaxHours";
import { isDateClosed, type StoreClosures } from "@/lib/storeClosures";

import {
  formatTime12h,
  chipLabels,
  dayHasRestriction,
  describeAvailability,
  normalizeDayAvailability,
  shiftConflictsWithAvailability,
  type DayAvailability,
  type WeeklyAvailability,
} from "@/types/availability";

// Only one schedule-cell popup (availability details, time-off details, or Smart Tap)
// may be open at a time across the whole grid — opening one closes any other.
let activeCellPopover: string | null = null;
const cellPopoverListeners = new Set<() => void>();
const subscribeCellPopover = (cb: () => void) => {
  cellPopoverListeners.add(cb);
  return () => { cellPopoverListeners.delete(cb); };
};
const getActiveCellPopover = () => activeCellPopover;
function setActiveCellPopover(id: string | null) {
  if (activeCellPopover === id) return;
  activeCellPopover = id;
  cellPopoverListeners.forEach((cb) => cb());
}


interface Profile {
  id: string;
  full_name: string;
  nickname?: string | null;
  profile_photo_url: string | null;
  hourly_wage?: number;
  /** Wage ladder (0144): false = this viewer may not see this person's pay -> hours only. */
  wage_visible?: boolean;
  display_order?: number;
  weekly_availability?: WeeklyAvailability | null;
  role?: string;
  min_weekly_hours?: number | string | null;
  max_weekly_hours?: number | string | null;
}
interface Holiday {
  id: string;
  holiday_name: string;
  holiday_date: string;
  holiday_type: string;
  user_id?: string | null;
  location_id?: string | null;
}

interface EmployeeRowProps {
  profile: Profile;
  shifts: any[];
  templates: any[];
  availabilityRequests: any[];
  currentWeekStart: Date;
  isEditable: boolean;
  onUpdate: () => void;
  canTakeShifts?: boolean;
  currentUserId?: string;
  onEditShift?: (shift: any) => void;
  isDraggable?: boolean;
  isPublished?: boolean;
  publishedSnapshot?: any[];
  canViewAllWages?: boolean;
  isCompactMode?: boolean;
  holidays?: Holiday[];
  /** Store Closures (RC-110): closed days are only tinted; shifts and punches still work there. */
  storeClosures?: StoreClosures | null;
  allShifts?: any[];
  onSmartTap?: (userId: string, dayIndex: number, shiftDate: string, template: any, stationId?: string | null) => void;
  onNewShift?: (userId: string, dayIndex: number, shiftDate: string) => void;
  /** Optional small badge shown next to the name (e.g. "Manager"). */
  roleBadge?: string;
  /** Stations enabled at the location (station mode only; passed to SmartTap popover). */
  stations?: { id: string; name: string; color?: string | null }[];
  /** Station section this row sits in (station mode only; null = Unassigned). Defaults the new shift's station. */
  sectionStationId?: string | null;
  /** Opens the employee profile dialog as an overlay on the schedule (instead of navigating to /users). */
  onOpenProfile?: (profile: Profile) => void;
  /** RC-115: when given, the hours popover shows "Hide this week" for this employee. */
  onHideThisWeek?: (profileId: string) => void;
}

/** Station mode shows one person in several sections, so drag/drop and popup ids carry the section. */
export const rowIdSuffix = (sectionStationId: string | null | undefined) =>
  sectionStationId === undefined ? "" : `@${(sectionStationId ?? "none").replace(/-/g, "")}`;
/** Strip the station-section suffix from a row / drop id. */
export const stripRowIdSuffix = (id: string) => id.replace(/@[0-9a-z]*/i, "");


function shortDisplayName(profile: { full_name: string; nickname?: string | null }) {
  const displayName = getDisplayName(profile.full_name, profile.nickname);
  const parts = displayName.split(' ');
  const firstName = parts[0];
  const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1].charAt(0)}.` : '';
  return `${firstName}${lastInitial}`;
}

function EmployeeRowComponent({
  profile,
  shifts,
  templates,
  availabilityRequests,
  currentWeekStart,
  isEditable,
  onUpdate,
  canTakeShifts,
  currentUserId,
  onEditShift,
  isDraggable = false,
  isPublished = true,
  publishedSnapshot,
  canViewAllWages = false,
  isCompactMode = false,
  holidays = [],
  storeClosures = null,
  allShifts = [],
  onSmartTap,
  onNewShift,
  roleBadge,
  stations,
  sectionStationId,
  onOpenProfile,
  onHideThisWeek,
}: EmployeeRowProps) {
  const idSuffix = rowIdSuffix(sectionStationId);

  const { canApproveRequests } = useUserRole();
  const hoursPopoverKey = `${profile.id}${idSuffix}-hours`;
  const activeGridPopover = useSyncExternalStore(subscribeCellPopover, getActiveCellPopover);
  const hoursPopoverOpen = activeGridPopover === hoursPopoverKey;
  const setHoursPopoverOpen = (open: boolean) => {
    if (open) setActiveCellPopover(hoursPopoverKey);
    else if (activeGridPopover === hoursPopoverKey) setActiveCellPopover(null);
  };
  const { currentLocation } = useAppLocation();
  const { data: storeWeeklyHours } = useLocationWeeklyHours(currentLocation?.id);
  const { data: laborRules } = useScheduleLaborRules(currentLocation?.id);
  const weekDays = Array.from({
    length: 7
  }, (_, i) => addDays(currentWeekStart, i));
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: profile.id + idSuffix,
    disabled: !isDraggable || profile.id === "unassigned"
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1
  };
  const calculateTotalHours = () => {
    const totalHours = shifts.reduce((t, shift) => t + paidShiftHours(shift.start_time, shift.end_time, laborRules), 0);
    return totalHours.toFixed(1);
  };
  const calculateTotalWages = () => {
    const hours = parseFloat(calculateTotalHours());
    const wage = profile.hourly_wage ?? 0; // no invented wage — shows "wage missing"
    return (hours * wage).toFixed(2);
  };

  // Compute the last 3 unique template IDs this employee worked LAST WEEK
  // allShifts already contains only last week's shifts (pre-filtered in Schedule.tsx)
  const recentTemplateIds = useMemo(() => {
    const employeeShifts = allShifts
      .filter(s => s.user_id === profile.id && s.template_id)
      .sort((a: any, b: any) => (b.shift_date || '').localeCompare(a.shift_date || ''));
    
    const seen = new Set<string>();
    const result: string[] = [];
    for (const s of employeeShifts) {
      if (!seen.has(s.template_id)) {
        seen.add(s.template_id);
        result.push(s.template_id);
        if (result.length >= 3) break;
      }
    }
    return result;
  }, [allShifts, profile.id]);
  const rowMinHours = normalizeHours(profile.min_weekly_hours);
  const rowMaxHours = normalizeHours(profile.max_weekly_hours);
  const rowScheduledHours = parseFloat(calculateTotalHours());
  // v3 card: other-store week totals from the cross-store flags already loaded for the visible week (0158).
  // Display only; this store's hours stay calculateTotalHours(), and pay is unchanged.
  const weekStartStr = format(currentWeekStart, "yyyy-MM-dd");
  const weekEndStr = format(addDays(currentWeekStart, 6), "yyyy-MM-dd");
  const otherStoreTotals = otherStoreWeekTotals(useCrossLocationFlagsContext(), profile.id, weekStartStr, weekEndStr, laborRules);
  // Jordan 9:12 AM PT: the store list and the "· N stores" suffix show only when the person has at least
  // one shift (published or draft) at 2 or more stores in the visible week.
  const storesWithShifts = (shifts.length > 0 ? 1 : 0) + otherStoreTotals.length;
  const hasCrossStore = storesWithShifts >= 2;
  const combinedScheduledHours = round1(rowScheduledHours + otherStoreTotals.reduce((t, o) => t + o.hours, 0));
  const cardScheduledHours = hasCrossStore ? combinedScheduledHours : rowScheduledHours;
  const storeTotalRows: StoreTotalRow[] = [
    {
      name: currentLocation?.name || "This store",
      kind: "this",
      hours: rowScheduledHours,
      pending: shifts.some((sh: any) => isGridShiftDraft(sh, isPublished, publishedSnapshot)),
    },
    ...otherStoreTotals.map((o): StoreTotalRow => ({ name: o.name, kind: "other", hours: round1(o.hours), pending: o.pending })),
  ];
  const rowHoursStatus = hoursStatus(cardScheduledHours, rowMinHours, rowMaxHours);

    return <div ref={setNodeRef} style={style} className={`grid gap-0 border-b border-dotted border-border/50 relative auto-rows-fr min-w-[700px] grid-cols-[110px_repeat(7,1fr)] md:grid-cols-[130px_repeat(7,1fr)] lg:grid-cols-[180px_repeat(7,1fr)] xl:grid-cols-[200px_repeat(7,1fr)]`}>
      <div className={`flex items-center gap-1 border-r border-border bg-muted/30 overflow-hidden ${isCompactMode ? 'min-h-[26px] px-1 py-0.5' : 'min-h-[60px] p-2'}`}>
        {/* Drag Handle inside employee card */}
        {isDraggable && profile.id !== "unassigned" && (
          <div {...attributes} {...listeners} className="flex-shrink-0 cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground relative after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']">
            <GripVertical className="h-4 w-4" />
          </div>
        )}
        {profile.id !== "unassigned" ? <Popover open={hoursPopoverOpen} onOpenChange={setHoursPopoverOpen}>
        <PopoverTrigger asChild>
        <div role="button" tabIndex={0} aria-haspopup="dialog" className={`flex items-center cursor-pointer hover:bg-accent/50 rounded p-1 transition-colors flex-1 min-w-0 ${isCompactMode ? 'gap-1' : 'gap-2'}`}>
            {!isCompactMode && (
              <Avatar className="flex-shrink-0 hidden lg:flex h-10 w-10">
                <AvatarImage src={profile.profile_photo_url || undefined} />
                <AvatarFallback className="text-sm">{getDisplayName(profile.full_name, profile.nickname).charAt(0)}</AvatarFallback>
              </Avatar>
            )}
            {!isCompactMode && (
              <div className="flex-1 min-w-0">
                <p className="text-xs md:text-sm font-semibold leading-tight truncate mb-0.5" title={getDisplayName(profile.full_name, profile.nickname)}>
                  {(() => {
                    const displayName = getDisplayName(profile.full_name, profile.nickname);
                    const parts = displayName.split(' ');
                    const firstName = parts[0];
                    const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1].charAt(0)}.` : '';
                    return `${firstName}${lastInitial}`;
                  })()}
                </p>
                <div className="flex flex-col gap-0.5 min-w-0">
                  {roleBadge && (
                    <span className="px-1.5 py-0 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-muted text-muted-foreground border border-border whitespace-nowrap self-start max-w-full truncate">
                      {roleBadge}
                    </span>
                  )}
                  <p className="text-[10px] md:text-xs text-muted-foreground leading-tight truncate">
                    {/* Always the hour count. Colored only when min and/or max is set; otherwise it
                        inherits the original muted style. "Set min max hours" lives in the popover only. */}
                    <span className={rowHoursStatus === "none" ? undefined : HOURS_STATUS_TEXT_CLASS[rowHoursStatus]} data-testid="row-hours" data-status={rowHoursStatus}>{hasCrossStore ? cardScheduledHours.toFixed(1) : calculateTotalHours()} hrs{hasCrossStore ? ` · ${storesWithShifts} stores` : ""}</span>{canViewAllWages && profile.wage_visible !== false && (profile.hourly_wage == null ? <> · wage missing</> : <> · ${calculateTotalWages()}</>)}
                  </p>
                </div>
              </div>
            )}
            {isCompactMode && (
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <p className="text-xs md:text-sm font-semibold leading-tight truncate flex-1 min-w-0" title={getDisplayName(profile.full_name, profile.nickname)}>
                  {(() => {
                    const displayName = getDisplayName(profile.full_name, profile.nickname);
                    const parts = displayName.split(' ');
                    const firstName = parts[0];
                    const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1].charAt(0)}.` : '';
                    return `${firstName}${lastInitial}`;
                  })()}
                </p>
                {roleBadge && (
                  <span className="px-1 py-0 rounded-full text-[9px] font-semibold uppercase bg-muted text-muted-foreground border border-border whitespace-nowrap flex-shrink-0">
                    {roleBadge}
                  </span>
                )}
              </div>
            )}
          </div>
        </PopoverTrigger>
        <PopoverContent side="right" align="start" sideOffset={10} className="w-[340px] rounded-2xl p-4" onOpenAutoFocus={(e) => e.preventDefault()}>
          <EmployeeHoursPopover
            profileId={profile.id}
            name={shortDisplayName(profile)}
            roleLabel={profile.role ? (ROLE_DISPLAY_NAMES[profile.role as AppRole] ?? null) : null}
            photoUrl={profile.profile_photo_url}
            scheduled={cardScheduledHours}
            storeTotals={hasCrossStore ? storeTotalRows : undefined}
            min={rowMinHours}
            max={rowMaxHours}
            canSetMinMax={canApproveRequests}
            canViewProfile={canApproveRequests && !!onOpenProfile}
            onViewProfile={() => {
              setHoursPopoverOpen(false);
              if (onOpenProfile) onOpenProfile(profile);
            }}
            onHideThisWeek={onHideThisWeek ? () => {
              setHoursPopoverOpen(false);
              onHideThisWeek(profile.id);
            } : undefined}
          />
        </PopoverContent>
        </Popover> : <span className="text-sm font-medium text-muted-foreground">Unassigned</span>}
      </div>

      {weekDays.map((day, dayIndex) => {
      const realDayKey = format(day, "EEEE").toLowerCase() as keyof typeof storeWeeklyHours;
      const cellDateStr = format(day, "yyyy-MM-dd");
      const isToday = cellDateStr === getTodayInPST();
      // Filter by shift_date (source of truth) instead of day_of_week which can be inconsistent
      const dayShifts = shifts.filter(s => s.shift_date === cellDateStr);
      const dayAvailability = availabilityRequests.filter(r => {
        // Compare date strings directly to avoid timezone issues
        if (r.time_scope === "multi_day" && r.end_date) {
          return cellDateStr >= r.start_date && cellDateStr <= r.end_date;
        }
        return r.start_date === cellDateStr;
      });
      
      // Get weekly availability for this day
      const dayNames: (keyof WeeklyAvailability)[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
      const dayName = dayNames[dayIndex];
      const weeklyAvailabilityForDay = profile.weekly_availability?.[dayName];
      
      // Check if this employee has a birthday on this day
      const hasBirthday = holidays.some(h => h.holiday_type === 'birthday' && h.user_id === profile.id && h.holiday_date === cellDateStr);
      const isClosedDay = isDateClosed(cellDateStr, storeClosures);
      
       return <DayCell 
         key={dayIndex} 
         userId={profile.id} 
         dayIndex={dayIndex} 
         shifts={dayShifts} 
         availabilityRequests={dayAvailability} 
         weeklyAvailability={weeklyAvailabilityForDay}
         storeDayHours={storeWeeklyHours?.[realDayKey]}
         onUpdate={onUpdate} 
         canTakeShifts={canTakeShifts} 
         currentUserId={currentUserId} 
         onEditShift={onEditShift} 
         isPublished={isPublished} 
         publishedSnapshot={publishedSnapshot}
         isToday={isToday}
         isClosedDay={isClosedDay}
         isCompactMode={isCompactMode}
         hasBirthday={hasBirthday}
         profileName={getDisplayName(profile.full_name, profile.nickname)}
         templates={templates}
         recentTemplateIds={recentTemplateIds}
         onSmartTap={onSmartTap}
         onNewShift={onNewShift}
         cellDateStr={cellDateStr}
         stations={stations}
         sectionStationId={sectionStationId}
         idSuffix={idSuffix}
       />;

    })}
    </div>;
}
function DayCell({
  userId,
  dayIndex,
  shifts,
  availabilityRequests,
  weeklyAvailability,
  storeDayHours,
  onUpdate,
  canTakeShifts,
  currentUserId,
  onEditShift,
  isPublished,
  publishedSnapshot,
  isToday = false,
  isClosedDay = false,
  isCompactMode = false,
  hasBirthday = false,
  profileName = "",
  templates = [],
  recentTemplateIds = [],
  onSmartTap,
  onNewShift,
  cellDateStr = "",
  stations,
  sectionStationId,
  idSuffix = "",
}: {
  userId: string;
  dayIndex: number;
  shifts: any[];
  availabilityRequests: any[];
  weeklyAvailability?: DayAvailability;
  storeDayHours?: { open: string; close: string };
  onUpdate: () => void;
  canTakeShifts?: boolean;
  currentUserId?: string;
  onEditShift?: (shift: any) => void;
  isPublished?: boolean;
  publishedSnapshot?: any[];
  isToday?: boolean;
  /** Store Closures: gray tint only. Never blocks adding/editing shifts or punches. */
  isClosedDay?: boolean;
  isCompactMode?: boolean;
  hasBirthday?: boolean;
  profileName?: string;
  templates?: any[];
  recentTemplateIds?: string[];
  onSmartTap?: (userId: string, dayIndex: number, shiftDate: string, template: any, stationId?: string | null) => void;
  onNewShift?: (userId: string, dayIndex: number, shiftDate: string) => void;
  cellDateStr?: string;
  stations?: { id: string; name: string; color?: string | null }[];
  sectionStationId?: string | null;
  idSuffix?: string;
}) {

  const dropId = `drop-${userId}${idSuffix}-${dayIndex}`;
  const {
    setNodeRef,
    isOver
  } = useDroppable({
    id: dropId
  });
  
  // Popup open state is shared grid-wide (one popup at a time)
  const activePopover = useSyncExternalStore(subscribeCellPopover, getActiveCellPopover);
  const smartTapKey = `${userId}${idSuffix}-${dayIndex}-smarttap`;
  const availKey = `${userId}${idSuffix}-${dayIndex}-avail`;
  const timeOffKey = (requestId: string) => `${userId}${idSuffix}-${dayIndex}-timeoff-${requestId}`;
  const smartTapOpen = activePopover === smartTapKey;
  const availabilityPopoverOpen = activePopover === availKey;
  const timeOffPopoverId = activePopover?.startsWith(`${userId}${idSuffix}-${dayIndex}-timeoff-`)
    ? activePopover.slice(`${userId}${idSuffix}-${dayIndex}-timeoff-`.length)
    : null;
  // Cross-store flag: same shared one-popup-at-a-time state, keyed per flag index.
  const crossLocPrefix = `${userId}${idSuffix}-${dayIndex}-crossloc-`;
  const crossLocOpenIndex = activePopover?.startsWith(crossLocPrefix) ? Number(activePopover.slice(crossLocPrefix.length)) : null;
  const setCrossLocOpenIndex = (i: number | null) => setActiveCellPopover(i === null ? null : crossLocPrefix + i);
  const crossLocFlags = flagsForCell(useCrossLocationFlagsContext(), userId, cellDateStr);
  const setSmartTapOpen = (open: boolean) => setActiveCellPopover(open ? smartTapKey : null);
  const setAvailabilityPopoverOpen = (open: boolean) => setActiveCellPopover(open ? availKey : null);
  const setTimeOffPopoverId = (requestId: string | null) => setActiveCellPopover(requestId ? timeOffKey(requestId) : null);
  const hasStationPicker = !!(stations && stations.length > 0 && userId !== "unassigned");
  const canSmartTap = (!!onSmartTap || !!onNewShift) && (templates.length > 0 || hasStationPicker || !!onNewShift) && shifts.length === 0 && userId !== "unassigned";

  
  // Normalize (migrates legacy "can only work" windows into can't-work blocks)
  const dayPref = useMemo(
    () => (weeklyAvailability ? normalizeDayAvailability(weeklyAvailability, storeDayHours) : undefined),
    [weeklyAvailability, storeDayHours]
  );

  const hasLimitedAvailability = dayHasRestriction(dayPref);
  const availabilityChips = chipLabels(dayPref);

  const normalizeTime = (time: string) => time?.substring(0, 5) || "";

  const shiftConflicts = (shift: any) =>
    shiftConflictsWithAvailability(
      dayPref,
      normalizeTime(shift.start_time),
      normalizeTime(shift.end_time)
    );

  // Check if any shift covers the availability restriction

  
  const visibleTimeOff = availabilityRequests.filter(request => {
          // Check if any shift covers this time-off request
          const isCoveredByShift = shifts.some(shift => {
            if (request.time_scope !== "partial_day") return true; // Full day requests are always covered if there's any shift
            if (request.start_time && request.end_time) {
              const shiftStart = shift.start_time;
              const shiftEnd = shift.end_time;
              const reqStart = request.start_time;
              const reqEnd = request.end_time;
              return shiftStart < reqEnd && shiftEnd > reqStart;
            }
            return true;
          });
          // Only show if NOT covered by any shift
          return !isCoveredByShift;
        });
  const showSplitBlockedCell = shifts.length === 0 && hasLimitedAvailability && visibleTimeOff.length > 0 && userId !== "unassigned";
  const availabilityLines = dayPref?.available === false ? ["Unavailable all day"] : availabilityChips;
  const handleAvailabilityTap = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (smartTapOpen || !availabilityPopoverOpen) setAvailabilityPopoverOpen(true);
    else {
      setAvailabilityPopoverOpen(false);
      if (canSmartTap) setSmartTapOpen(true);
    }
  };

  // Station mode: the shift gets its own station only when the pick differs from the template's (else it inherits).
  const handleSmartTapSelect = (template: any, pickedStationId?: string | null) => {
    setSmartTapOpen(false);
    const override = hasStationPicker && pickedStationId && pickedStationId !== (template?.station_id ?? null) ? pickedStationId : null;
    onSmartTap?.(userId, dayIndex, cellDateStr, template, override);
  };

  const handleNewShift = () => {
    setSmartTapOpen(false);
    onNewShift?.(userId, dayIndex, cellDateStr);
  };

  return <div ref={setNodeRef} data-closed-day={isClosedDay ? 'true' : undefined} style={{
    touchAction: 'none'
  }} className={`${isCompactMode ? 'min-h-[26px]' : 'min-h-[60px] p-1.5'} border-r last:border-r-0 border-border transition-colors ${isOver ? "bg-accent/50" : isClosedDay ? "bg-muted/60 hover:bg-muted/70" : "hover:bg-muted/30"} flex items-stretch overflow-hidden ${canSmartTap ? 'cursor-pointer' : ''}`}>
    <SmartTapPopover
      open={smartTapOpen}
      onOpenChange={setSmartTapOpen}
      templates={templates}
      recentTemplateIds={recentTemplateIds}
      onSelectTemplate={handleSmartTapSelect}
      isCompactMode={isCompactMode}
      stations={hasStationPicker ? stations : undefined}
      defaultStationId={sectionStationId ?? null}
      onNewShift={onNewShift ? handleNewShift : undefined}
    >

      <div 
        className={`${isCompactMode ? 'flex flex-col w-full' : 'flex flex-col w-full gap-1 justify-center'}`}
        onClick={canSmartTap ? () => setSmartTapOpen(true) : undefined}
      >
        {/* Birthday Indicator — compact view only. In normal view the day header already shows
            "🎂 Name's B-Day"; compact view hides the header line, so the cell keeps it there. Display only. */}
        {hasBirthday && isCompactMode && (
          <div className="flex-1 min-h-[26px] flex items-center justify-center border-0 rounded-none bg-amber-50 dark:bg-amber-950/30 text-[10px]">
            <div className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
              <CakeSlice className="h-3 w-3" />
              <span>{profileName.split(' ')[0]}'s B-Day</span>
            </div>
          </div>
        )}
        {/* Weekly Availability — icon-only hatched box; shown only when no shift shares the cell
            (with a shift, the marker moves onto the shift card itself).
            Uniform two-tap: 1st tap = availability details, 2nd tap = Smart Tap (add shift). */}
        {hasLimitedAvailability && userId !== "unassigned" && shifts.length === 0 && (
          <Popover open={availabilityPopoverOpen} onOpenChange={setAvailabilityPopoverOpen}>
            <PopoverAnchor asChild>
              {showSplitBlockedCell ? <SplitBlockedCell compact={isCompactMode} requests={visibleTimeOff} onClick={handleAvailabilityTap} /> : <HatchClock
                className={`${isCompactMode ? 'flex-1 min-h-[26px] rounded-none' : 'rounded flex-1 min-h-[55px]'} cursor-pointer transition-opacity hover:opacity-90`}
                clockClassName={isCompactMode ? "h-4 w-4" : "h-7 w-7"}
                onClick={handleAvailabilityTap}
              />}
            </PopoverAnchor>
            <PopoverContent className="w-64 p-3" side="top" onOpenAutoFocus={(e) => e.preventDefault()} onPointerDownOutside={(e) => { const t = e.target as HTMLElement; if (t.closest?.('[data-availability-box]')) e.preventDefault(); }}>
              <AvailabilityDetails lines={availabilityLines} />
              {showSplitBlockedCell && visibleTimeOff.map((request) => <div key={request.id} className="pt-3 mt-3 border-t border-border"><TimeOffRequestDetails request={request} /></div>)}
            </PopoverContent>
          </Popover>
        )}
        
        {shifts.map(shift => {
          // A shift is a draft (unpublished) if:
          // 1. Schedule was never published (!isPublished), OR
          // 2. Schedule is published but this shift is NEW (not in snapshot), OR
          // 3. Schedule is published but this shift was MODIFIED since last publish
          const snapshotShift = publishedSnapshot?.find((s: any) => s.id === shift.id);
          const isNewShiftAfterPublish = isPublished && publishedSnapshot && publishedSnapshot.length > 0 && !snapshotShift;
          const isShiftModified = snapshotShift && (
            snapshotShift.user_id !== shift.user_id ||
            snapshotShift.start_time !== shift.start_time ||
            snapshotShift.end_time !== shift.end_time ||
            snapshotShift.template_id !== shift.template_id ||
            snapshotShift.shift_date !== shift.shift_date ||
            snapshotShift.day_of_week !== shift.day_of_week
          );
          // Shift is a draft if schedule never published, or if it's new/modified after publish
          const isShiftDraft = !isPublished || isNewShiftAfterPublish || isShiftModified;
          
          // Check if shift overlaps with any time-off request
          const conflictingTimeOff = availabilityRequests.filter(request => {
            // Full day time-off always conflicts
            if (request.time_scope !== "partial_day") return true;
            // Partial day: check time overlap
            if (request.start_time && request.end_time) {
              const shiftStart = shift.start_time;
              const shiftEnd = shift.end_time;
              const reqStart = request.start_time;
              const reqEnd = request.end_time;
              return shiftStart < reqEnd && shiftEnd > reqStart;
            }
            return true;
          });
          const hasTimeOffConflict = conflictingTimeOff.length > 0;
          
          // Also check weekly availability conflict
          const hasAvailabilityConflict = shiftConflicts(shift);
          


          return <ShiftCard
            key={shift.id}
            shift={shift}
            onDelete={onUpdate}
            onEdit={() => onEditShift?.(shift)}
            isPublished={!isShiftDraft}
            isCompactMode={isCompactMode}
            hasTimeOffConflict={hasTimeOffConflict}
            conflictingTimeOff={conflictingTimeOff}
            hasAvailabilityNote={hasLimitedAvailability && userId !== "unassigned"}
            hasAvailabilityConflict={hasAvailabilityConflict}
            availabilityLines={availabilityLines}
          />;
        })}
        {/* Cross-store double-booking flag: employee also works at another store in the org that day. */}
        {userId !== "unassigned" && crossLocFlags.map((flag, i) => (
          <CrossLocationFlagBox
            key={`${flag.location_name}-${flag.start_time}-${i}`}
            flag={flag}
            index={i}
            compact={!!isCompactMode}
            open={crossLocOpenIndex === i}
            smartTapOpen={smartTapOpen}
            setOpen={(o) => setCrossLocOpenIndex(o ? i : null)}
            setSmartTapOpen={setSmartTapOpen}
            canSmartTap={canSmartTap}
          />
        ))}
        {/* Only show time-off requests that don't have a conflicting shift covering them */}
        {!showSplitBlockedCell && visibleTimeOff.map(request => (
          <Popover key={request.id} open={timeOffPopoverId === request.id} onOpenChange={(open) => setTimeOffPopoverId(open ? request.id : null)}>
            <PopoverAnchor asChild>
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (smartTapOpen) {
                    // Smart Tap open: swap back to time-off details
                    setSmartTapOpen(false);
                    setTimeOffPopoverId(request.id);
                  } else if (timeOffPopoverId !== request.id) {
                    // First tap: show time-off details
                    setTimeOffPopoverId(request.id);
                  } else {
                    // Second tap: close details and open Smart Tap (add shift)
                    setTimeOffPopoverId(null);
                    if (canSmartTap) setSmartTapOpen(true);
                  }
                }}
                data-timeoff-box
                className={`${isCompactMode ? 'flex-1 min-h-[22px] flex flex-col justify-center items-center rounded-none' : 'p-1 rounded flex-1 min-h-[55px] flex flex-col justify-center items-center'} bg-muted/50 relative text-[10px] cursor-pointer hover:bg-muted/70 transition-colors`}
                style={{
                  background: timeOffHatch(isCompactMode)
                }}
              >
                <div className={`text-[10px] text-muted-foreground font-medium ${isCompactMode ? 'text-center' : ''}`}>
                  {request.time_scope === "partial_day" && request.start_time && request.end_time 
                    ? `${formatTime12h(request.start_time)} - ${formatTime12h(request.end_time)}` 
                    : scheduleBlockedLabel(request)}
                </div>
                {!isCompactMode && request.status === "pending" && (
                  <div className="text-[9px] font-semibold text-amber-600 dark:text-amber-500 uppercase tracking-wide">
                    PENDING
                  </div>
                )}
              </div>
            </PopoverAnchor>
            <PopoverContent className="w-72 p-3" side="top" onOpenAutoFocus={(e) => e.preventDefault()} onPointerDownOutside={(e) => { const t = e.target as HTMLElement; if (t.closest?.('[data-timeoff-box]')) e.preventDefault(); }}>
              <TimeOffRequestDetails request={request} />
            </PopoverContent>
          </Popover>
        ))}
      </div>
    </SmartTapPopover>
    </div>;
}

export const EmployeeRow = memo(EmployeeRowComponent);