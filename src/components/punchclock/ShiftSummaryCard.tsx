import React, { useState, useEffect } from 'react';
import { useClock } from '@/hooks/useClock';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';

import { Badge } from '@/components/ui/badge';
import { Clock, Coffee, LogOut, Play, Check, ArrowLeft, DoorOpen, Smartphone } from 'lucide-react';
import { format, differenceInMinutes } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { PUNCH_CLOCK_LOGO_LIGHT } from '@/lib/punchClockLogo';
import './ShiftSummaryCard.tiles.css';
import { formatInStoreTimezone } from '@/utils/timezoneUtils';

interface ShiftSummaryCardProps {
  user: {
    id: string;
    full_name: string;
    profile_photo_url?: string;
  };
  todayShift?: {
    id: string;
    start_time: string;
    end_time: string;
    shift_date: string;
  } | null;
  lastPunch?: {
    id: string;
    punch_type: string;
    punch_time: string;
    notes?: string;
    shift_id?: string;
  } | null;
  breakStatus?: {
    canEnd: boolean;
    remaining: number;
    breakDuration: number;
  } | null;
  locationId: string;
  timezone: string;
  onClockIn: () => void;
  onBreak: (type: 'break_start' | 'break_end', duration: number, kind?: 'unpaid' | 'paid') => void;
  /** Store meal length (labor_rules.meal_break_duration, blank = 30). */
  mealBreakMinutes?: number;
  /** Store rest length (labor_rules.rest_break_duration). null/0/missing = no Rest button. */
  restBreakMinutes?: number | null;
  onClockOut: () => void;
  onEndBreak: () => void;
  onBack: () => void;
  canClockIn: boolean;
  isClockedIn: boolean;
  isOnBreak: boolean;
  isDayMode: boolean;
  userRole?: string | null;
  onExitPunchClock?: () => void;
  /** Part 3 tap guard: true from the first tap until the screen returns to the PIN pad. Disables the punch buttons. */
  isSaving?: boolean;
  /** Shown under the buttons while a punch request is in flight. */
  savingLabel?: string | null;
  /** Tablet mode only: shows "Open app" under End Shift. Omitted = the card is exactly as before. */
  onOpenApp?: () => void;
  /** True while Open app is signing the employee in. */
  openAppBusy?: boolean;
  /** Store's shared tablet mode (location_settings.tablet_mode_enabled). Open app only exists when this is on. */
  tabletModeEnabled?: boolean;
}

interface BreakRecord {
  id: string;
  type: 'meal' | 'rest';
  startTime: Date;
  endTime?: Date;
  duration: number; // minutes
  status: 'taken' | 'in_progress' | 'missed';
}

export function ShiftSummaryCard({
  user,
  todayShift,
  lastPunch,
  breakStatus,
  locationId,
  timezone,
  onClockIn,
  onBreak,
  onClockOut,
  onEndBreak,
  onBack,
  canClockIn,
  isClockedIn,
  isOnBreak,
  isDayMode,
  userRole,
  onExitPunchClock,
  isSaving = false,
  savingLabel = null,
  onOpenApp,
  openAppBusy = false,
  tabletModeEnabled = false,
  mealBreakMinutes = 30,
  restBreakMinutes = null,
}: ShiftSummaryCardProps) {
  const canExitPunchClock = !!onExitPunchClock && !!userRole &&
    ['manager', 'admin', 'org_admin', 'brand_admin', 'super_admin'].includes(userRole);
  const currentTime = useClock(1000);
  const [hoursWorked, setHoursWorked] = useState({ hours: 0, minutes: 0 });
  const [clockInTime, setClockInTime] = useState<Date | null>(null);
  const [breaks, setBreaks] = useState<BreakRecord[]>([]);

  // Fetch today's punches to calculate hours and breaks
  useEffect(() => {
    const fetchTodayPunches = async () => {
      if (!user.id || !locationId) return;

      // Get all punches from today (using 16-hour lookback for overnight)
      const now = new Date();
      const lookbackTime = new Date(now.getTime() - 16 * 60 * 60 * 1000);

      // Don't filter by location_id strictly — some legacy punches were
      // recorded with NULL location_id, which would otherwise hide the
      // active session and show 00:00 Hours Worked.
      const { data: punches } = await supabase
        .from('time_punches')
        .select('*')
        .eq('user_id', user.id)
        .or(`location_id.eq.${locationId},location_id.is.null`)
        .gte('punch_time', lookbackTime.toISOString())
        .order('punch_time', { ascending: true });

      if (!punches || punches.length === 0) {
        setClockInTime(null);
        setBreaks([]);
        return;
      }

      // Find the first clock_in that starts the current session
      let sessionStart: Date | null = null;
      const breakRecords: BreakRecord[] = [];
      let currentBreakStart: { time: Date; notes?: string } | null = null;

      for (const punch of punches) {
        const punchTime = new Date(punch.punch_time);
        
        if (punch.punch_type === 'clock_in') {
          // Reset session if this is a new clock-in after a clock-out
          if (!sessionStart || (punches.find(p => p.punch_type === 'clock_out' && new Date(p.punch_time) > sessionStart! && new Date(p.punch_time) < punchTime))) {
            sessionStart = punchTime;
          }
        } else if (punch.punch_type === 'break_start' && sessionStart) {
          currentBreakStart = { time: punchTime, notes: punch.notes };
        } else if ((punch.punch_type === 'break_end' || punch.punch_type === 'clock_in') && currentBreakStart) {
          const notes = currentBreakStart.notes?.toLowerCase() || '';
          const isMealBreak = notes.includes('30') || notes.includes('unpaid') || notes.includes('meal');
          const duration = differenceInMinutes(punchTime, currentBreakStart.time);
          
          breakRecords.push({
            id: punch.id,
            type: isMealBreak ? 'meal' : 'rest',
            startTime: currentBreakStart.time,
            endTime: punchTime,
            duration,
            status: 'taken',
          });
          currentBreakStart = null;
        } else if (punch.punch_type === 'clock_out') {
          // Session ended - if there's an open break, mark it
          if (currentBreakStart) {
            const notes = currentBreakStart.notes?.toLowerCase() || '';
            const isMealBreak = notes.includes('30') || notes.includes('unpaid') || notes.includes('meal');
            const duration = differenceInMinutes(punchTime, currentBreakStart.time);
            
            breakRecords.push({
              id: punch.id,
              type: isMealBreak ? 'meal' : 'rest',
              startTime: currentBreakStart.time,
              endTime: punchTime,
              duration,
              status: 'taken',
            });
            currentBreakStart = null;
          }
        }
      }

      // If currently on break, add in-progress break
      if (currentBreakStart && isOnBreak) {
        const notes = currentBreakStart.notes?.toLowerCase() || '';
        const isMealBreak = notes.includes('30') || notes.includes('unpaid') || notes.includes('meal');
        const duration = differenceInMinutes(new Date(), currentBreakStart.time);
        
        breakRecords.push({
          id: 'in-progress',
          type: isMealBreak ? 'meal' : 'rest',
          startTime: currentBreakStart.time,
          duration,
          status: 'in_progress',
        });
      }

      setClockInTime(sessionStart);
      setBreaks(breakRecords);
    };

    fetchTodayPunches();
  }, [user.id, locationId, isOnBreak, lastPunch?.id]);

  // Calculate hours worked in real-time
  useEffect(() => {
    if (!clockInTime || !isClockedIn) {
      setHoursWorked({ hours: 0, minutes: 0 });
      return;
    }

    const now = new Date();
    let totalMinutes = differenceInMinutes(now, clockInTime);

    // Subtract completed break time (unpaid breaks only)
    const unpaidBreakMinutes = breaks
      .filter(b => b.type === 'meal' && b.status === 'taken')
      .reduce((acc, b) => acc + b.duration, 0);
    
    totalMinutes = Math.max(0, totalMinutes - unpaidBreakMinutes);

    // If on break, subtract current break time if it's unpaid
    if (isOnBreak && breakStatus) {
      const currentBreak = breaks.find(b => b.status === 'in_progress');
      if (currentBreak?.type === 'meal') {
        totalMinutes = Math.max(0, totalMinutes - currentBreak.duration);
      }
    }

    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    setHoursWorked({ hours, minutes });
  }, [currentTime, clockInTime, isClockedIn, breaks, isOnBreak, breakStatus]);

  const initials = user.full_name
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const formatTimeWorked = () => {
    return `${hoursWorked.hours.toString().padStart(2, '0')}:${hoursWorked.minutes.toString().padStart(2, '0')}`;
  };

  const getBreakLabel = (type: 'meal' | 'rest') => {
    return type === 'meal' ? 'Meal break' : 'Rest break';
  };


  // ---- Option B layout (Jordan picked, Dec 14 2026). UI only: every handler call below is the same
  // call the previous buttons made. ----
  const clockedOut = !isClockedIn && !isOnBreak;
  const onShift = isClockedIn && !isOnBreak;
  // Open app exists ONLY when the store's shared tablet mode is on (Jordan). Tablet mode off: no
  // Open app tile at all, three tiles instead. Tablet mode on but Open app does not apply right now
  // (on break, clocked out, no code held): the tile is shown greyed and disabled (no handler).
  // PunchClock passes onOpenApp only when shouldShowOpenApp(...) is true, which requires tablet mode on.
  const showOpenAppTile = tabletModeEnabled === true;
  const openAppEnabled = !!onOpenApp && onShift && !isSaving && !openAppBusy;

  const mealTile = (
    <Button
      key="meal"
      variant="secondary"
      data-tile="meal"
      className="ssc-tile flex-col bg-amber-500/20 hover:bg-amber-500/30 border-2 border-amber-500/50 text-amber-700 dark:text-amber-300"
      onClick={() => onBreak('break_start', mealBreakMinutes, 'unpaid')}
      disabled={!onShift || isSaving}
    >
      <Coffee className="ssc-tile-icon" />
      <span className="ssc-tile-label">{mealBreakMinutes}m Meal</span>
      <span className="ssc-tile-sub">Unpaid</span>
    </Button>
  );
  const restMinutes = restBreakMinutes && restBreakMinutes > 0 ? restBreakMinutes : null;
  const restTile = (
    <Button
      key="rest"
      variant="secondary"
      data-tile="rest"
      className="ssc-tile flex-col bg-blue-500/20 hover:bg-blue-500/30 border-2 border-blue-500/50 text-blue-700 dark:text-blue-300"
      onClick={() => restMinutes && onBreak('break_start', restMinutes, 'paid')}
      disabled={!onShift || isSaving}
    >
      <Coffee className="ssc-tile-icon" />
      <span className="ssc-tile-label">{restMinutes}m Rest</span>
      <span className="ssc-tile-sub">Paid</span>
    </Button>
  );
  const openAppTile = (
    <Button
      key="openapp"
      variant="outline"
      data-tile="openapp"
      className="ssc-tile flex-col border-2"
      onClick={onOpenApp}
      disabled={!openAppEnabled}
    >
      <Smartphone className="ssc-tile-icon" />
      <span className="ssc-tile-label">{openAppBusy && onOpenApp ? 'Opening…' : 'Open app'}</span>
    </Button>
  );
  const endShiftTile = (
    <Button
      key="endshift"
      variant="destructive"
      data-tile="endshift"
      className="ssc-tile flex-col"
      onClick={onClockOut}
      disabled={!onShift || isSaving}
    >
      <LogOut className="ssc-tile-icon" />
      <span className="ssc-tile-label">End Shift</span>
    </Button>
  );
  const clockInTile = (
    <Button
      key="clockin"
      data-tile="clockin"
      className="ssc-tile flex-col"
      onClick={onClockIn}
      disabled={!canClockIn || isSaving}
    >
      <Play className="ssc-tile-icon" />
      <span className="ssc-tile-label">Clock In</span>
    </Button>
  );
  const endBreakTile = (
    <Button
      key="endbreak"
      data-tile="endbreak"
      variant={breakStatus?.canEnd ? 'default' : 'outline'}
      className="ssc-tile flex-col"
      onClick={onEndBreak}
      disabled={!breakStatus?.canEnd || isSaving}
    >
      <Coffee className="ssc-tile-icon" />
      <span className="ssc-tile-label">
        {breakStatus?.canEnd
          ? 'End Break'
          : `Wait ${Math.floor((breakStatus?.remaining || 0) / 60)}:${((breakStatus?.remaining || 0) % 60).toString().padStart(2, '0')}`}
      </span>
    </Button>
  );

  // Same tiles in every state; the ones that don't apply are greyed + disabled, not hidden.
  const spanTile = (t: React.ReactElement) =>
    React.cloneElement(t, { className: t.props.className + ' ssc-tile-span' } as any);
  // Tablet mode on: 2x2 tiles, same tiles in every state; the ones that don't apply are greyed + disabled.
  // Tablet mode off: Meal + Rest on the top row, the primary tile (End Shift / Clock In / End Break) spans the second row.
  // No Rest button at this store: Meal takes the full row so the grid stays even.
  const breakTiles = restMinutes ? [mealTile, restTile] : [spanTile(mealTile)];
  const tiles = showOpenAppTile
    ? clockedOut
      ? [clockInTile, openAppTile, ...breakTiles]
      : isOnBreak
        ? [endBreakTile, openAppTile, ...breakTiles]
        : restMinutes
          ? [mealTile, restTile, endShiftTile, openAppTile]
          : [spanTile(mealTile), endShiftTile, openAppTile]
    : clockedOut
      ? [...breakTiles, spanTile(clockInTile)]
      : isOnBreak
        ? [...breakTiles, spanTile(endBreakTile)]
        : [...breakTiles, spanTile(endShiftTile)];

  const statusText = isOnBreak ? 'On Break' : isClockedIn ? 'Clocked In' : 'Clocked Out';
  const statusOn = isClockedIn || isOnBreak;

  return (
    <div className="ssc-root w-full flex justify-center">
      <div className="ssc-card bg-white dark:bg-card rounded-2xl shadow-neumorphic-lg border border-border/30 flex flex-col">
        {/* Header: Back inside the card (top-left), status pill (top-right) */}
        <div className="ssc-header flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            onClick={onBack}
            className="ssc-back shrink-0 border border-border/60 bg-muted/40 text-foreground hover:bg-muted"
          >
            <ArrowLeft className="ssc-back-icon" />
            Back
          </Button>
          <Badge
            variant="secondary"
            className={`ssc-status shrink-0 ${statusOn ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
          >
            <span className={`ssc-status-dot ${statusOn ? 'bg-primary' : 'bg-muted-foreground/60'}`} />
            {statusText}
          </Badge>
        </div>

        <div className="ssc-body">
          {/* Employee info + status */}
          <div className="ssc-info flex flex-col items-center justify-center text-center">
            <Avatar className="ssc-avatar border-4 border-primary/20 shadow-neumorphic">
              <AvatarImage src={user.profile_photo_url} alt={user.full_name} />
              <AvatarFallback className="ssc-initials font-semibold bg-primary/10 text-primary">
                {initials}
              </AvatarFallback>
            </Avatar>

            <div className="ssc-name text-center">
              <h2 className="ssc-name-text font-bold text-foreground">{user.full_name}</h2>
              <p className="ssc-date text-muted-foreground">
                {formatInStoreTimezone(currentTime, 'EEEE, MMMM d', timezone)}
              </p>
            </div>

            {(isClockedIn || isOnBreak) ? (
              <div className="ssc-hours w-full rounded-xl bg-muted/50 text-center">
                <p className="ssc-hours-num font-bold font-mono text-foreground tracking-tight">
                  {formatTimeWorked()}
                </p>
                <p className="ssc-hours-label text-muted-foreground">Hours Worked</p>
                {clockInTime && (
                  <div className="ssc-started flex items-center justify-center gap-2 text-muted-foreground">
                    <Clock className="ssc-started-icon" />
                    <span>Started at {formatInStoreTimezone(clockInTime, 'h:mm a', timezone)}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="ssc-hours w-full rounded-xl bg-muted/50 text-center">
                {todayShift ? (
                  <div className="ssc-started flex items-center justify-center gap-2 text-muted-foreground">
                    <Clock className="ssc-started-icon" />
                    <span>
                      Scheduled: {format(new Date(`2000-01-01T${todayShift.start_time}`), 'h:mm a')} - {format(new Date(`2000-01-01T${todayShift.end_time}`), 'h:mm a')}
                    </span>
                  </div>
                ) : (
                  <div className="ssc-started flex items-center justify-center gap-2 text-amber-600 font-medium">
                    <span>⚠️ Not scheduled today</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Actions: 2x2 tiles + Exit Punch Clock */}
          <div className="ssc-actions flex flex-col justify-center">
            <div className="ssc-tiles grid grid-cols-2">
              {tiles}
            </div>

            {savingLabel && (
              <p className="text-center text-base text-muted-foreground ssc-saving" role="status" aria-live="polite">{savingLabel}</p>
            )}

            {/* Manager-only: Exit Punch Clock (same role gate as before) */}
            {canExitPunchClock && (
              <Button
                variant="outline"
                className="ssc-exit w-full border-2 border-dashed border-muted-foreground/30 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={onExitPunchClock}
              >
                <DoorOpen className="mr-2 h-5 w-5" />
                Exit Punch Clock
              </Button>
            )}

            {/* Break History */}
            {breaks.length > 0 && (
              <div className="ssc-history space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Break History</p>
                {breaks.map((breakRecord, index) => (
                  <div key={breakRecord.id || index} className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/30">
                    <div className="flex items-center gap-3">
                      <Coffee className="h-4 w-4 text-muted-foreground" />
                      <div>
                        <p className="text-sm font-medium">{getBreakLabel(breakRecord.type)}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatInStoreTimezone(breakRecord.startTime, 'h:mm a', timezone)}
                          {breakRecord.endTime && ` - ${formatInStoreTimezone(breakRecord.endTime, 'h:mm a', timezone)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {breakRecord.status === 'in_progress'
                          ? `${breakRecord.duration}m...`
                          : `${breakRecord.duration}m`
                        }
                      </span>
                      {breakRecord.status === 'taken' && (
                        <Check className="h-4 w-4 text-emerald-500" />
                      )}
                      {breakRecord.status === 'in_progress' && (
                        <Badge variant="secondary" className="text-xs">Active</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Powered by + logo, centered at the bottom of the card (same as the PIN pad: h-10, opacity-70).
            The card is white in both day and night mode, so the light-mode logo (dark "croo" text) is used. */}
        <div className="ssc-footer flex items-center justify-center gap-3">
          <span className="text-base font-medium text-muted-foreground">Powered by</span>
          <img src={PUNCH_CLOCK_LOGO_LIGHT} alt="Croo" className="ssc-logo w-auto opacity-70" />
        </div>
      </div>
    </div>
  );
}
