import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { supabase } from '@/integrations/supabase/client';
import { savePunches } from '@/lib/punches';
import { friendlyPunchError } from '@/lib/punchEditGuard';
import { toast } from 'sonner';
import { format, subDays } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { Clock, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocation } from '@/hooks/useLocation';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { ShiftCardFields } from '@/components/timecard/ShiftCardFields';
import { useScheduleLaborRules } from '@/hooks/useScheduleLaborRules';
import { storeBreakMinutes, storeBreakNotes } from '@/lib/storeBreakLengths';

interface Profile {
  id: string;
  full_name: string;
  profile_photo_url: string | null;
}

interface QuickPunchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profiles: Profile[];
  selectedDate: Date;
  onPunchCreated?: () => void;
}

export function QuickPunchDialog({
  open,
  onOpenChange,
  profiles,
  selectedDate,
  onPunchCreated
}: QuickPunchDialogProps) {
  const { currentLocation } = useLocation();
  const { timezone, toISO, getTodayInTimezone } = useLocationTimezone();
  // This store's labor_rules (meal + rest lengths). Null/loading = 30 min meal / 10 min rest.
  const { data: storeLaborRules } = useScheduleLaborRules(currentLocation?.id);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [punchDate, setPunchDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [showClockOut, setShowClockOut] = useState(false);
  const [includeBreak, setIncludeBreak] = useState(false);
  const [breakStartTime, setBreakStartTime] = useState('');
  const [breakEndTime, setBreakEndTime] = useState('');
  const [breakType, setBreakType] = useState<'paid' | 'unpaid'>('unpaid');
  const [saving, setSaving] = useState(false);
  const [scheduledShifts, setScheduledShifts] = useState<Array<{ id: string; user_id: string; start_time: string; end_time: string }>>([]);
  const [activePunchUserIds, setActivePunchUserIds] = useState<Set<string>>(new Set());

  // Reset and set defaults when dialog opens
  useEffect(() => {
    if (open) {
      // Use location timezone for default time, not device time
      const nowTime = formatInTimeZone(new Date(), timezone, 'HH:mm');
      setStartTime(nowTime);
      setEndTime('');
      setShowClockOut(false);
      setBreakStartTime('');
      setBreakEndTime('');
      setBreakType('unpaid');
      setIncludeBreak(false);
      setSelectedUserId('');
      // Default to the selected date from schedule
      setPunchDate(format(selectedDate, 'yyyy-MM-dd'));
    }
  }, [open, selectedDate]);

  // Fetch scheduled shifts for the punch date (location-scoped via profile list)
  useEffect(() => {
    if (!open || !punchDate || profiles.length === 0) {
      setScheduledShifts([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const userIds = profiles.map(p => p.id);
      const { data } = await supabase
        .from('scheduled_shifts')
        .select('id, user_id, start_time, end_time')
        .eq('shift_date', punchDate)
        .in('user_id', userIds)
        .eq('is_phantom', false);
      if (cancelled) return;
      setScheduledShifts(((data || []) as any[])
        .filter(s => s.user_id && s.start_time && s.end_time)
        .map(s => ({ id: s.id, user_id: s.user_id, start_time: s.start_time, end_time: s.end_time })));
    })();
    return () => { cancelled = true; };
  }, [open, punchDate, profiles]);

  // Fetch active punches for the selected date so we can hide already-clocked-in employees
  useEffect(() => {
    if (!open || !punchDate || !currentLocation) {
      setActivePunchUserIds(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      const start = new Date(punchDate + 'T00:00:00').toISOString();
      const end = new Date(punchDate + 'T23:59:59.999').toISOString();

      const { data: clockIns } = await supabase
        .from('time_punches')
        .select('user_id, punch_time')
        .eq('location_id', currentLocation.id)
        .eq('punch_type', 'clock_in')
        .gte('punch_time', start)
        .lte('punch_time', end);

      const { data: clockOuts } = await supabase
        .from('time_punches')
        .select('user_id, punch_time')
        .eq('location_id', currentLocation.id)
        .eq('punch_type', 'clock_out')
        .gte('punch_time', start)
        .lte('punch_time', end);

      if (cancelled) return;
      const active = new Set<string>();
      clockIns?.forEach(punch => {
        const hasClockOut = clockOuts?.some(co =>
          co.user_id === punch.user_id &&
          new Date(co.punch_time) > new Date(punch.punch_time)
        );
        if (!hasClockOut) active.add(punch.user_id);
      });
      setActivePunchUserIds(active);
    })();
    return () => { cancelled = true; };
  }, [open, punchDate, currentLocation]);

  // Quick Fill = today's scheduled shifts that haven't ended and aren't already punched in
  const isToday = punchDate === getTodayInTimezone();
  const nowHM = formatInTimeZone(new Date(), timezone, 'HH:mm');
  const toHM = (t: string) => t.slice(0, 5);
  const formatAmPm = (hm: string) => {
    const [h, m] = hm.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour = h % 12 || 12;
    return `${hour}:${m.toString().padStart(2, '0')} ${suffix}`;
  };
  const remainderShifts = isToday
    ? scheduledShifts
        .filter(s => toHM(s.end_time) > nowHM && !activePunchUserIds.has(s.user_id))
        .sort((a, b) => toHM(a.start_time).localeCompare(toHM(b.start_time)))
    : [];

  void 0;

  // Check if a time is in the future (using location timezone, not device time)
  const isTimeInFuture = (time: string): boolean => {
    if (!time || punchDate !== getTodayInTimezone()) return false;
    // Compare against location's current time, not device time
    const nowTime = formatInTimeZone(new Date(), timezone, 'HH:mm');
    return time > nowTime;
  };

  // Calculate break duration in minutes
  const getBreakDurationMinutes = () => {
    if (!breakStartTime || !breakEndTime) return 0;
    const [startH, startM] = breakStartTime.split(':').map(Number);
    const [endH, endM] = breakEndTime.split(':').map(Number);
    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;
    return endMinutes - startMinutes;
  };

  const handleQuickPunchNow = async () => {
    if (!selectedUserId) {
      toast.error('Please select an employee');
      return;
    }

    // HARD GUARD: never write a punch with NULL location_id
    if (!currentLocation?.id) {
      toast.error('Location not loaded yet. Please wait a moment and try again.');
      return;
    }

    // Validate no future times
    if (isTimeInFuture(startTime)) {
      toast.error('Clock in time cannot be in the future');
      return;
    }
    if (showClockOut && endTime && isTimeInFuture(endTime)) {
      toast.error('Clock out time cannot be in the future');
      return;
    }
    if (includeBreak && breakStartTime && isTimeInFuture(breakStartTime)) {
      toast.error('Break start time cannot be in the future');
      return;
    }
    if (includeBreak && breakEndTime && isTimeInFuture(breakEndTime)) {
      toast.error('Break end time cannot be in the future');
      return;
    }

    // Validate break duration if break is included
    if (includeBreak && breakStartTime && breakEndTime) {
      const breakDuration = getBreakDurationMinutes();
      const requiredMinutes = storeBreakMinutes(breakType, storeLaborRules);
      
      if (breakDuration < requiredMinutes) {
        toast.error(`${breakType === 'unpaid' ? 'Meal' : 'Paid'} break must be at least ${requiredMinutes} minutes`);
        return;
      }
    }

    setSaving(true);
    try {
      // Use timezone-aware conversion to ISO string
      const clockInISO = toISO(punchDate, startTime);

      // Create clock-in punch
      await savePunches({
          user_id: selectedUserId,
          punch_type: 'clock_in',
          punch_time: clockInISO,
          location_id: currentLocation?.id
        });

      // If break included, create break punches
      // IMPORTANT: Use full format "<N> minute unpaid break" / "<N> minute paid break" (store lengths, default 30/10)
      // to match PunchClock.tsx format - otherwise break enforcement reads wrong duration
      if (includeBreak && breakStartTime) {
        const breakStartISO = toISO(punchDate, breakStartTime);
        const breakNotes = storeBreakNotes(breakType, storeLaborRules);
        
        await savePunches({
            user_id: selectedUserId,
            punch_type: 'break_start',
            punch_time: breakStartISO,
            notes: breakNotes,
            location_id: currentLocation?.id
          });

        // Create break end if provided
        if (breakEndTime) {
          const breakEndISO = toISO(punchDate, breakEndTime);
          await savePunches({
              user_id: selectedUserId,
              punch_type: 'break_end',
              punch_time: breakEndISO,
              notes: breakNotes,
              location_id: currentLocation?.id
            });
        }
      }

      // If end time provided and clock out is shown, also create clock-out
      if (showClockOut && endTime) {
        const clockOutISO = toISO(punchDate, endTime);
        await savePunches({
            user_id: selectedUserId,
            punch_type: 'clock_out',
            punch_time: clockOutISO,
            location_id: currentLocation?.id
          });
        toast.success('Shift recorded successfully');
      } else {
        toast.success('Employee punched in');
      }

      onPunchCreated?.();
      onOpenChange(false);
    } catch (error) {
      console.error('Error creating punch:', error);
      toast.error(friendlyPunchError(error, 'Failed to create punch'));
    } finally {
      setSaving(false);
    }
  };

  const selectedProfile = profiles.find(p => p.id === selectedUserId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm duo-punch-dialog max-h-[calc(100dvh-2rem)] sm:max-h-[85dvh] flex flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 px-6 pt-6 pb-3 border-b">
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Quick Punch
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {/* Date Selector */}
          <div className="space-y-2">
            <Label>Date</Label>
            <div className="flex items-center gap-2">
              <Button size="icon-sm"
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={() => {
                  const current = new Date(punchDate + 'T12:00:00');
                  setPunchDate(format(subDays(current, 1), 'yyyy-MM-dd'));
                }}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Input
                type="date"
                value={punchDate}
                onChange={(e) => setPunchDate(e.target.value)}
                max={getTodayInTimezone()}
                className="flex-1 text-center"
              />
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="shrink-0"
                onClick={() => {
                  const current = new Date(punchDate + 'T12:00:00');
                  const today = getTodayInTimezone();
                  const nextDate = format(new Date(current.getTime() + 86400000), 'yyyy-MM-dd');
                  if (nextDate <= today) {
                    setPunchDate(nextDate);
                  }
                }}
                disabled={punchDate >= getTodayInTimezone()}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>


          {/* Employee Selection */}
          <div className="space-y-2">
            <Label>Employee</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger>
                <SelectValue placeholder="Select employee" />
              </SelectTrigger>
              <SelectContent>
                {profiles
                  .map(p => ({
                    ...p,
                    remainderShift: remainderShifts.find(s => s.user_id === p.id)
                  }))
                  .sort((a, b) => {
                    if (a.remainderShift && !b.remainderShift) return -1;
                    if (!a.remainderShift && b.remainderShift) return 1;
                    if (a.remainderShift && b.remainderShift) {
                      return toHM(a.remainderShift.start_time).localeCompare(toHM(b.remainderShift.start_time));
                    }
                    return a.full_name.localeCompare(b.full_name);
                  })
                  .map(p => (
                    <SelectItem key={p.id} value={p.id}>
                      <div className="flex items-center gap-2 w-full">
                        <Avatar className="h-6 w-6">
                          <AvatarImage src={p.profile_photo_url || undefined} />
                          <AvatarFallback className="text-xs">{p.full_name.charAt(0)}</AvatarFallback>
                        </Avatar>
                        <span className={`flex-1 truncate ${p.remainderShift ? 'font-medium text-primary' : ''}`}>
                          {p.full_name}
                        </span>
                        {p.remainderShift && (
                          <span className="text-xs text-muted-foreground ml-auto shrink-0">
                            today @ {formatAmPm(toHM(p.remainderShift.start_time))}
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* Selected Employee Preview */}
          {selectedProfile && (
            <div className="flex items-center gap-3 p-3 bg-primary/5 rounded-lg border">
              <Avatar className="h-10 w-10">
                <AvatarImage src={selectedProfile.profile_photo_url || undefined} />
                <AvatarFallback>{selectedProfile.full_name.charAt(0)}</AvatarFallback>
              </Avatar>
              <span className="font-medium">{selectedProfile.full_name}</span>
            </div>
          )}

          {/* Time Inputs + Break */}
          <ShiftCardFields
            title="Shift"
            clockIn={startTime}
            clockOut={endTime}
            onClockIn={setStartTime}
            onClockOut={setEndTime}
            clockOutSlot={showClockOut ? (
              <div className="space-y-2">
                <label className="text-sm font-medium flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  Clock Out
                  <Button size="xs"
                    type="button"
                    variant="ghost"
                    className="text-xs text-muted-foreground ml-auto"
                    onClick={() => {
                      setShowClockOut(false);
                      setEndTime('');
                    }}
                  >
                    Remove
                  </Button>
                </label>
                <Input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            ) : (
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => setShowClockOut(true)}
                >
                  + Add Clock Out
                </Button>
              </div>
            )}
            breaks={includeBreak ? [{ key: 'break', startTime: breakStartTime, endTime: breakEndTime, type: breakType }] : []}
            onBreakChange={(_i, patch) => {
              if (patch.type !== undefined) setBreakType(patch.type);
              if (patch.startTime !== undefined) setBreakStartTime(patch.startTime);
              if (patch.endTime !== undefined) setBreakEndTime(patch.endTime);
            }}
            onBreakRemove={() => { setIncludeBreak(false); setBreakStartTime(''); setBreakEndTime(''); }}
            onAddBreak={includeBreak ? undefined : () => setIncludeBreak(true)}
            addBreakDisabled={!startTime}
            breaksLabel="Break"
          />

          {!showClockOut && (
            <p className="text-xs text-muted-foreground text-center">
              Clock out can be added later when they leave.
            </p>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t px-6 py-3 gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">
            Cancel
          </Button>
          <Button 
            onClick={handleQuickPunchNow} 
            disabled={saving || !selectedUserId || !startTime || (includeBreak && !breakStartTime) || (showClockOut && !endTime)}
            className="flex-1"
          >
            {saving ? 'Saving...' : (showClockOut && endTime) ? 'Record Shift' : 'Punch In'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}