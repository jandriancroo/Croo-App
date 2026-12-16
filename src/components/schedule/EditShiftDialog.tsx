import { useState, useEffect } from "react";
import { shiftIntersectsTemporaryWindow } from "@/lib/temporaryAvailability";
import {
  describeAvailability,
  normalizeDayAvailability,
  shiftConflictsWithAvailability,
} from "@/types/availability";

import { useQueryClient } from "@tanstack/react-query";
import { deleteShift, updateShiftTimes } from "@/lib/scheduleActions";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { useLocationWeeklyHours } from "@/hooks/useLocationWeeklyHours";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ShiftStationSelect, stationIdToSave } from "@/components/schedule/ShiftStationSelect";
import { useScheduleStations } from "@/hooks/useLocationStations";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { format, addDays, subDays, differenceInCalendarDays } from "date-fns";
import { ConflictWarningDialog } from "./ConflictWarningDialog";
import { useCrossLocationFlagsContext } from "./CrossLocationFlag";
import { crossLocationConflicts } from "@/hooks/useCrossLocationFlags";
import { ArrowUp, Trash2, AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Coffee } from "lucide-react";
import { ShiftOfferDialog } from "./ShiftOfferDialog";
import { parseDateStringInTimezone } from "@/utils/timezoneUtils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { BreakEditor } from "./BreakEditor";
import { useBreakCoverageEnabled } from "@/hooks/useBreakCoverageEnabled";
import { ShiftBreak, normalizeBreaks } from "@/types/shiftBreak";
import { useShiftMealHint } from "@/hooks/useScheduleLaborRules";


interface EditShiftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shift: any;
  profiles: any[];
  templates: any[];
  onUpdate: () => void;
  scheduleId: string;
  currentWeekStart: Date;
  currentUserId?: string;
  availabilityRequests?: any[];
  isAdmin?: boolean;
  isShiftPublished?: boolean;
}

export function EditShiftDialog({ 
  open, 
  onOpenChange, 
  shift, 
  profiles, 
  templates,
  onUpdate,
  scheduleId,
  currentWeekStart,
  currentUserId,
  availabilityRequests = [],
  isAdmin = false,
  isShiftPublished = true
}: EditShiftDialogProps) {
  const queryClient = useQueryClient();
  const crossLocationFlags = useCrossLocationFlagsContext();
  const { currentLocation } = useAppLocation();
  const { timezone } = useLocationTimezone();
  const [startTime, setStartTime] = useState(shift.start_time);
  const [endTime, setEndTime] = useState(shift.end_time);
  const [selectedUserId, setSelectedUserId] = useState(shift.user_id || "unassigned");
  const [position, setPosition] = useState(shift.template_id || "");
  // Station mode only: the shift's own station (null = follow its template's station).
  const { stations, enabled: stationsOn } = useScheduleStations(currentLocation?.id);
  const [stationPick, setStationPick] = useState<string | null>((shift as any).station_id ?? null);
  const [selectedDays, setSelectedDays] = useState<number[]>([shift.day_of_week]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showConflictWarning, setShowConflictWarning] = useState(false);
  const [conflictDetails, setConflictDetails] = useState<any[]>([]);
  const [offeredShifts, setOfferedShifts] = useState<any[]>([]);
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [showOfferDialog, setShowOfferDialog] = useState(false);

  const [breaks, setBreaks] = useState<ShiftBreak[]>(normalizeBreaks((shift as any)?.breaks));
  const breakCoverageEnabled = useBreakCoverageEnabled(currentLocation?.id);
  const { data: storeWeeklyHours } = useLocationWeeklyHours(currentLocation?.id);

  // Build schedule query key for optimistic updates
  const scheduleQueryKey = ['schedule', currentLocation?.id, format(currentWeekStart, 'yyyy-MM-dd')];

  const weekDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  useEffect(() => {
    if (open) {
      fetchOfferedShifts();
    }
  }, [open]);

  const fetchOfferedShifts = async () => {
    try {
      const { data, error } = await supabase
        .from('shift_offers')
        .select(`
          id,
          shift_id,
          offered_by_user_id,
          status,
          scheduled_shifts!inner (
            id,
            start_time,
            end_time,
            shift_date,
            day_of_week,
            user_id,
            template_id,
            shift_templates (
              template_name,
              position
            )
          ),
          profiles!shift_offers_offered_by_user_id_fkey (
            full_name
          )
        `)
        .eq('status', 'available')
        .eq('scheduled_shifts.schedule_id', scheduleId);

      if (error) throw error;
      setOfferedShifts(data || []);
    } catch (error) {
      console.error('Error fetching offered shifts:', error);
    }
  };

  const checkForConflicts = (userId: string, dayIndices: number[]) => {
    if (userId === "unassigned" || !availabilityRequests) return [];

    const employee = profiles.find((p) => p.id === userId);
    if (!employee) return [];

    const conflicts: any[] = [];

    dayIndices.forEach((dayIndex) => {
      const shiftDate = format(addDays(currentWeekStart, dayIndex), "yyyy-MM-dd");
      
      const conflictingRequests = availabilityRequests.filter((request) => {
        if (request.user_id !== userId) return false;

        const reqDate = parseDateStringInTimezone(request.start_date, timezone);
        const cellDate = parseDateStringInTimezone(shiftDate, timezone);

        if (request.time_scope === "multi_day" && request.end_date) {
          const endDate = parseDateStringInTimezone(request.end_date, timezone);
          return cellDate >= reqDate && cellDate <= endDate;
        }
        // Temporary availability blocks with windows only warn when this shift's times intersect one.
        return reqDate.toDateString() === cellDate.toDateString() &&
          shiftIntersectsTemporaryWindow(request, { start_time: startTime, end_time: endTime });
      });

      conflictingRequests.forEach((req) => {
        conflicts.push({
          employeeName: employee.full_name,
          date: shiftDate,
          requestType: req.request_type,
          timeScope: req.time_scope,
          status: req.status,
          startTime: req.start_time,
          endTime: req.end_time,
        });
      });
    });

    return conflicts;
  };

  const handleDayToggle = (dayIndex: number) => {
    setSelectedDays(prev => 
      prev.includes(dayIndex) 
        ? prev.filter(d => d !== dayIndex)
        : [...prev, dayIndex]
    );
  };


  const handleSave = async (skipConflictCheck = false) => {
    if (!selectedUserId || selectedUserId === "unassigned") {
      toast.error("Pick an employee — shifts can't be left unassigned.");
      return;
    }
    // Check for conflicts if not already confirmed
    if (!skipConflictCheck) {
      const detectedConflicts: any[] = checkForConflicts(selectedUserId, selectedDays);

      // Cross-store overlap (0158): warn-only, same dialog. Dates = the picked date plus any extra selected days.
      {
        const originalDateStr =
          shift.shift_date || format(addDays(currentWeekStart, shift.day_of_week), "yyyy-MM-dd");
        const targetDate = editDate || originalDateStr;
        const dates = new Set<string>([targetDate]);
        if (targetDate === originalDateStr) {
          selectedDays.forEach((dayIndex) => dates.add(format(addDays(currentWeekStart, dayIndex), "yyyy-MM-dd")));
        }
        const employeeName = profiles.find((p) => p.id === selectedUserId)?.full_name ?? "";
        detectedConflicts.push(...crossLocationConflicts(crossLocationFlags, selectedUserId, Array.from(dates), { start_time: startTime, end_time: endTime }, employeeName));
      }

      if (detectedConflicts.length > 0) {
        setConflictDetails(detectedConflicts);
        setShowConflictWarning(true);
        return;
      }
    }

    setSaving(true);
    try {
      // If an offered shift was selected, approve it
      if (selectedOfferId) {
        const { error: offerError } = await supabase
          .from('shift_offers')
          .update({ status: 'approved' })
          .eq('id', selectedOfferId);

        if (offerError) throw offerError;
      }

      // The Date picker (editDate) is the source of truth for the shift's day.
      // If it changed, this is a MOVE: persist both shift_date and day_of_week.
      const originalDateStr =
        shift.shift_date || format(addDays(currentWeekStart, shift.day_of_week), "yyyy-MM-dd");
      const isDateMove = editDate !== originalDateStr;
      const movedShiftDate = isDateMove ? editDate : originalDateStr;
      // day_of_week on desktop is an offset from the visible week start (0 = Monday).
      const movedDayOfWeek = isDateMove
        ? differenceInCalendarDays(new Date(editDate + "T12:00:00"), currentWeekStart)
        : shift.day_of_week;
      const isSingleDayMove = isDateMove;


      // Update the current shift
      // One write, through the shared save (same columns as before: times + person, position, breaks, date move).
      await updateShiftTimes(shift.id, startTime, endTime, {
        user_id: selectedUserId === "unassigned" ? null : selectedUserId,
        template_id: position || null,
        ...(stationsOn ? { station_id: stationIdToSave(stationPick, templates.find((t: any) => t.id === position)?.station_id) } : {}),
        breaks: breakCoverageEnabled ? breaks : (shift?.breaks ?? []),
        ...(isSingleDayMove
          ? { day_of_week: movedDayOfWeek, shift_date: movedShiftDate }
          : {}),
      });

      // Optimistically update the cache immediately so Schedule Tools reflects changes
      const updatedUserId = selectedUserId === "unassigned" ? null : selectedUserId;
      const selectedTemplate = templates.find((t: any) => t.id === position);
      queryClient.setQueryData(scheduleQueryKey, (old: any) => {
        if (!old) return old;
        return {
          ...old,
          shifts: old.shifts.map((s: any) =>
            s.id === shift.id
              ? { ...s, start_time: startTime, end_time: endTime, user_id: updatedUserId, template_id: position || null, template: selectedTemplate || s.template, ...(stationsOn ? { station_id: stationIdToSave(stationPick, selectedTemplate?.station_id) } : {}), day_of_week: movedDayOfWeek, shift_date: movedShiftDate }
              : s
          ),
        };
      });


      // If multiple days selected, create/update shifts for other days.
      // Skipped entirely for a single-day move (the shift itself was relocated above).
      for (const dayIndex of isSingleDayMove ? [] : selectedDays) {
        if (dayIndex === movedDayOfWeek) continue; // Skip current day


        const shiftDate = format(addDays(currentWeekStart, dayIndex), "yyyy-MM-dd");
        
        // Check if shift already exists for this user/day
        const { data: existing } = await supabase
          .from("scheduled_shifts")
          .select("id")
          .eq("schedule_id", scheduleId)
          .eq("day_of_week", dayIndex)
          .eq("user_id", selectedUserId === "unassigned" ? null : selectedUserId)
          .maybeSingle();

        if (existing) {
          // Update existing shift
          await supabase
            .from("scheduled_shifts")
            .update({
              start_time: startTime,
              end_time: endTime,
              template_id: position || null,
            })
            .eq("id", existing.id);
        } else {
          // Create new shift
          await supabase
            .from("scheduled_shifts")
            .insert({
              schedule_id: scheduleId,
              day_of_week: dayIndex,
              shift_date: shiftDate,
              start_time: startTime,
              end_time: endTime,
              user_id: selectedUserId === "unassigned" ? null : selectedUserId,
              template_id: position || null,
              is_time_off: false,
            });
        }
      }

      toast.success("Shift updated");
      onUpdate();
      onOpenChange(false);
    } catch (error: any) {
      console.error("Error updating shift:", error);
      toast.error("Failed to update shift");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!shift.id) return;
    
    if (!confirm("Delete this shift?")) return;
    
    setDeleting(true);
    try {
      await deleteShift(shift.id);

      // Optimistically remove from cache so Schedule Tools updates instantly
      queryClient.setQueryData(scheduleQueryKey, (old: any) => {
        if (!old) return old;
        return { ...old, shifts: old.shifts.filter((s: any) => s.id !== shift.id) };
      });

      toast.success("Shift deleted");
      onUpdate();
      onOpenChange(false);
    } catch (error) {
      console.error("Error deleting shift:", error);
      toast.error("Failed to delete shift");
    } finally {
      setDeleting(false);
    }
  };

  // Find overlapping time-off requests for the current shift
  const overlappingTimeOffRequests = availabilityRequests.filter(request => {
    if (request.user_id !== shift.user_id) return false;
    
    const shiftDate = shift.shift_date;
    const reqDate = request.start_date;
    
    // Check date overlap
    if (request.time_scope === "multi_day" && request.end_date) {
      if (shiftDate < reqDate || shiftDate > request.end_date) return false;
    } else {
      if (shiftDate !== reqDate) return false;
    }
    
    // For partial day, check time overlap
    if (request.time_scope === "partial_day" && request.start_time && request.end_time) {
      const shiftStart = shift.start_time;
      const shiftEnd = shift.end_time;
      return shiftStart < request.end_time && shiftEnd > request.start_time;
    }
    
    return true; // Full day request on same date
  });

  // Check weekly availability conflict for the employee
  const employee = profiles.find(p => p.id === shift.user_id);
  const dayNames = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
  const shiftDayOfWeek = shift.day_of_week;
  const dayName = dayNames[shiftDayOfWeek];
  const weeklyAvailability = normalizeDayAvailability(employee?.weekly_availability?.[dayName], storeWeeklyHours?.[dayName]);

  const hasAvailabilityConflict = shiftConflictsWithAvailability(
    weeklyAvailability,
    startTime,
    endTime
  );

  const formatTime12h = (time: string) => {
    const parts = time.split(":");
    const hour = parseInt(parts[0]);
    const minutes = parts[1];
    const ampm = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${minutes} ${ampm}`;
  };

  const getAvailabilityDescription = () => describeAvailability(weeklyAvailability);

  const selectedProfile = profiles.find((p: any) => p.id === selectedUserId);
  const canOfferUp = isShiftPublished && currentUserId && (isAdmin || shift.user_id === currentUserId);
  const shiftDateStr = shift.shift_date || format(addDays(currentWeekStart, shift.day_of_week), 'yyyy-MM-dd');
  const [editDate, setEditDate] = useState(shiftDateStr);

  useEffect(() => {
    if (open) setEditDate(shiftDateStr);
  }, [open, shiftDateStr]);

  const mealHint = useShiftMealHint(startTime, endTime, currentLocation?.id);
  const hasBreak = !!mealHint;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="app-dialog duo-popup max-w-sm max-h-[90dvh] flex flex-col overflow-hidden pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5" />
              Shift Details
            </DialogTitle>
          </DialogHeader>

          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-2 space-y-4 py-4">
            {/* Time-off conflict alert */}
            {overlappingTimeOffRequests.length > 0 && (
              <Alert variant="destructive" className="bg-amber-500/10 border-amber-500/50 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  <div className="font-medium">Time-Off Request Conflict</div>
                  {overlappingTimeOffRequests.map(req => (
                    <div key={req.id} className="text-sm mt-1">
                      {req.time_scope === "partial_day" && req.start_time && req.end_time
                        ? `${formatTime12h(req.start_time)} - ${formatTime12h(req.end_time)}`
                        : "Full Day"
                      }
                      {" "}• {req.status === "pending" ? "Pending" : "Approved"}
                      {req.notes && <span className="opacity-75"> — {req.notes}</span>}
                    </div>
                  ))}
                </AlertDescription>
              </Alert>
            )}

            {/* Weekly availability conflict alert */}
            {hasAvailabilityConflict && (
              <Alert variant="destructive" className="bg-amber-500/10 border-amber-500/50 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  <div className="font-medium">Availability Conflict</div>
                  <div className="text-sm mt-1">{getAvailabilityDescription()}</div>
                </AlertDescription>
              </Alert>
            )}

            {/* Date Selector — mirrors QuickPunch */}
            <div className="space-y-2">
              <Label>Date</Label>
              <div className="flex items-center gap-2">
                <Button size="icon-sm"
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => {
                    const current = new Date(editDate + 'T12:00:00');
                    setEditDate(format(subDays(current, 1), 'yyyy-MM-dd'));
                  }}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="flex-1 text-center"
                />
                <Button size="icon-sm"
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => {
                    const current = new Date(editDate + 'T12:00:00');
                    setEditDate(format(addDays(current, 1), 'yyyy-MM-dd'));
                  }}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Employee Selector */}
            <div className="space-y-2">
              <Label>Employee</Label>
              <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((profile: any) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      <div className="flex items-center gap-2 w-full">
                        <Avatar className="h-6 w-6">
                          <AvatarImage src={profile.profile_photo_url || undefined} />
                          <AvatarFallback className="text-xs">{(profile.full_name || '?').charAt(0)}</AvatarFallback>
                        </Avatar>
                        <span className="flex-1 truncate">{profile.full_name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Selected employee preview card */}
            {selectedProfile && (
              <div className="flex items-center gap-3 p-3 bg-primary/5 rounded-lg border">
                <Avatar className="h-10 w-10">
                  <AvatarImage src={selectedProfile.profile_photo_url || undefined} />
                  <AvatarFallback>{(selectedProfile.full_name || '?').charAt(0)}</AvatarFallback>
                </Avatar>
                <span className="font-medium">{selectedProfile.full_name}</span>
              </div>
            )}

            {/* Time Inputs — Start / End */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Start</Label>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>End</Label>
                <Input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>

            {/* Break hint */}
            {hasBreak && (
              <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 px-1">
                <Coffee className="h-3.5 w-3.5" />
                {mealHint}
              </div>
            )}

            {/* Quick Fill */}
            <div className="space-y-2">
              <Label htmlFor="position">Quick Fill</Label>
              <Select
                value={position || "none"}
                onValueChange={(val) => {
                  if (val.startsWith('offer-')) {
                    const offerId = val.replace('offer-', '');
                    const offer = offeredShifts.find(o => o.id === offerId);
                    if (offer && offer.scheduled_shifts) {
                      setSelectedOfferId(offerId);
                      setStartTime(offer.scheduled_shifts.start_time);
                      setEndTime(offer.scheduled_shifts.end_time);
                      if (offer.scheduled_shifts.template_id) {
                        setPosition(offer.scheduled_shifts.template_id);
                      } else {
                        setPosition(`offer-${offerId}`);
                      }
                    }
                  } else if (val !== "none") {
                    setSelectedOfferId(null);
                    setPosition(val);
                    const template = templates.find(t => t.id === val);
                    if (template) {
                      setStartTime(template.start_time);
                      setEndTime(template.end_time);
                    }
                  } else {
                    setSelectedOfferId(null);
                    setPosition("");
                  }
                }}
              >
                <SelectTrigger id="position">
                  <SelectValue placeholder="Select quick fill option" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>

                  {offeredShifts.length > 0 && offeredShifts.map((offer) => {
                    const shiftData = offer.scheduled_shifts;
                    const offeredBy = offer.profiles?.full_name || 'Unknown';
                    const templateName = shiftData?.shift_templates?.template_name || shiftData?.shift_templates?.position || 'Shift';
                    const formatTime = (time: string) => {
                      const [hours, minutes] = time.split(':');
                      const hour = parseInt(hours);
                      const ampm = hour >= 12 ? 'PM' : 'AM';
                      const displayHour = hour % 12 || 12;
                      return `${displayHour}:${minutes} ${ampm}`;
                    };
                    return (
                      <SelectItem
                        key={offer.id}
                        value={`offer-${offer.id}`}
                        className="font-semibold text-primary bg-primary/10 border-l-4 border-primary"
                      >
                        <div className="flex items-center gap-2">
                          <ArrowUp className="h-4 w-4 animate-pulse" />
                          <span className="italic">
                            {templateName} ({formatTime(shiftData.start_time)} - {formatTime(shiftData.end_time)}) - Offered by {offeredBy}
                          </span>
                        </div>
                      </SelectItem>
                    );
                  })}

                  {templates.map((template) => {
                    const formatTime = (time: string) => {
                      const [hours, minutes] = time.split(':');
                      const hour = parseInt(hours);
                      const ampm = hour >= 12 ? 'PM' : 'AM';
                      const displayHour = hour % 12 || 12;
                      return `${displayHour}:${minutes} ${ampm}`;
                    };
                    return (
                      <SelectItem key={template.id} value={template.id}>
                        {template.position || template.template_name} ({formatTime(template.start_time)} - {formatTime(template.end_time)})
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {stationsOn && (
              <ShiftStationSelect
                stations={stations}
                value={stationPick}
                templateStationId={templates.find((t: any) => t.id === position)?.station_id}
                onChange={setStationPick}
              />
            )}

            {/* Apply to Days */}
            <div className="space-y-2">
              <Label>Apply to Days</Label>
              <div className="grid grid-cols-2 gap-2 p-3 bg-muted/40 rounded-lg">
                {weekDays.map((day, index) => (
                  <div key={index} className="flex items-center space-x-2">
                    <Checkbox
                      id={`day-${index}`}
                      checked={selectedDays.includes(index)}
                      onCheckedChange={() => handleDayToggle(index)}
                    />
                    <label
                      htmlFor={`day-${index}`}
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      {day}
                    </label>
                  </div>
                ))}
              </div>
            </div>

            {breakCoverageEnabled && (
              <BreakEditor
                value={breaks}
                onChange={setBreaks}
                showCoverer
                coverers={profiles.map((p: any) => ({ id: p.id, full_name: p.full_name }))}
                shiftStart={startTime}
                shiftEnd={endTime}
              />
            )}
          </div>

          <DialogFooter className="shrink-0 flex-col gap-2 sm:flex-col sm:space-x-0">
            {/* Primary action row — mirrors QuickPunch */}
            <div className="flex w-full gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
                Cancel
              </Button>
              <Button onClick={() => handleSave()} disabled={saving} className="flex-1">
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
            {/* Secondary destructive/offer row */}
            <div className="flex w-full gap-2">
              {canOfferUp && (
                <Button variant="outline" onClick={() => setShowOfferDialog(true)} className="flex-1">
                  <ArrowUp className="h-4 w-4 mr-2" />
                  Offer Up
                </Button>
              )}
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={deleting || saving}
                className={canOfferUp ? "flex-1" : "w-full"}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {deleting ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    <ConflictWarningDialog
      open={showConflictWarning}
      onOpenChange={setShowConflictWarning}
      onConfirm={() => {
        setShowConflictWarning(false);
        handleSave(true);
      }}
      conflicts={conflictDetails}
    />

    <ShiftOfferDialog
      open={showOfferDialog}
      onOpenChange={setShowOfferDialog}
      shift={shift}
      onOfferCreated={() => {
        onUpdate();
        onOpenChange(false);
      }}
    />
    </>
  );
}
