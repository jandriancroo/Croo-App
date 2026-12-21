import { format, addDays } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { cn, formatTime12Hour } from '@/lib/utils';
import { grossShiftHours } from '@/utils/shiftUtils';

export interface MyWeekShift {
  id: string;
  user_id: string | null;
  start_time: string;
  end_time: string;
  shift_date: string;
  template?: { position: string | null; color: string | null } | null;
}

interface MobileMyWeekListProps<T extends MyWeekShift> {
  /** Monday of the viewed week. */
  weekStart: Date;
  /** The logged-in user's own shifts for this week, already filtered for visibility. */
  shifts: T[];
  todayStr: string | null;
  profile?: { full_name: string; profile_photo_url: string | null } | null;
  getShiftLabel: (shift: T) => string | null;
  isShiftPublished: (shift: T) => boolean;
  /** Same Offer Up eligibility as Day view. */
  canOfferUp: (shift: T) => boolean;
  onOfferUp: (shift: T) => void;
  /** Managers tapping their own shift open Edit Shift, same as Day view. */
  onShiftClick?: (shift: T) => void;
}

/** "Dec 14–20" within one month, "Dec 28 – Jan 3" across months. */
export function formatMyWeekRange(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  if (weekStart.getMonth() === end.getMonth()) {
    return format(weekStart, 'MMM d') + '–' + format(end, 'd');
  }
  return format(weekStart, 'MMM d') + ' – ' + format(end, 'MMM d');
}

export function MobileMyWeekList<T extends MyWeekShift>({
  weekStart,
  shifts,
  todayStr,
  profile,
  getShiftLabel,
  isShiftPublished,
  canOfferUp,
  onOfferUp,
  onShiftClick,
}: MobileMyWeekListProps<T>) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const totalHours = shifts.reduce((sum, s) => sum + grossShiftHours(s.start_time, s.end_time), 0);
  const initial = (profile?.full_name || '?').charAt(0).toUpperCase();

  return (
    <div data-testid="mobile-my-week">
      <div className="mt-2 flex items-center justify-between rounded-lg bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
        <span className="flex items-center gap-1">
          <CalendarDays className="h-3.5 w-3.5" />
          My Week
        </span>
        <span className="normal-case tracking-normal font-semibold text-foreground" data-testid="mobile-my-week-summary">
          {shifts.length} {shifts.length === 1 ? 'shift' : 'shifts'} · {totalHours.toFixed(1)} hrs
        </span>
      </div>

      <div className="mt-2 space-y-1.5">
        {days.map((day) => {
          const dayStr = format(day, 'yyyy-MM-dd');
          const isToday = !!todayStr && dayStr === todayStr;
          const dayLabel = format(day, 'EEE') + ' · ' + format(day, 'MMM d');
          const dayShifts = shifts
            .filter((s) => s.shift_date === dayStr)
            .sort((a, b) => a.start_time.localeCompare(b.start_time));

          if (dayShifts.length === 0) {
            return (
              <div
                key={dayStr}
                data-testid="mobile-my-week-off"
                data-date={dayStr}
                className={cn(
                  'flex items-center rounded-lg border border-border/30 bg-muted/40 px-3 py-1.5',
                  isToday && 'border-primary/40 bg-primary/[0.08]',
                )}
              >
                <span className={cn('text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/70', isToday && 'text-primary')}>
                  {dayLabel}
                </span>
                {isToday && (
                  <span className="ml-2 inline-flex items-center rounded-full border border-transparent bg-primary text-primary-foreground px-1.5 py-0 text-[9px] font-semibold uppercase tracking-wide">
                    Today
                  </span>
                )}
                <span className="mx-1.5 text-muted-foreground/50">—</span>
                <span className="text-xs text-muted-foreground/70">Off</span>
              </div>
            );
          }

          return dayShifts.map((shift, idx) => {
            const label = getShiftLabel(shift);
            const color = shift.template?.color || undefined;
            const published = isShiftPublished(shift);
            return (
              <div
                key={shift.id}
                data-testid="mobile-my-week-shift"
                data-date={dayStr}
                onClick={onShiftClick ? () => onShiftClick(shift) : undefined}
                className={cn(
                  'flex rounded-lg bg-card shadow-[0_1px_3px_rgba(0,0,0,0.08)] overflow-hidden relative',
                  published ? 'border border-border/30' : 'opacity-70 border-[3px] border-dashed border-border/70 grayscale-[30%]',
                  isToday && published && 'border-primary/40 bg-primary/[0.08]',
                  onShiftClick && 'cursor-pointer',
                )}
              >
                <div className="w-1 shrink-0" style={{ backgroundColor: color || 'hsl(var(--muted-foreground))' }} />
                <div className="flex-1 px-3 py-2 flex items-center">
                  <div className="flex items-center gap-3 w-full">
                    <Avatar className="h-9 w-9 shrink-0">
                      <AvatarImage src={profile?.profile_photo_url || undefined} />
                      <AvatarFallback>{initial}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={cn('text-[11px] font-semibold uppercase tracking-wide text-muted-foreground', isToday && 'text-primary')}>
                          {idx === 0 ? dayLabel : dayLabel + ' · Shift ' + (idx + 1)}
                        </span>
                        {isToday && idx === 0 && (
                          <span className="inline-flex items-center rounded-full border border-transparent bg-primary text-primary-foreground px-1.5 py-0 text-[9px] font-semibold uppercase tracking-wide">
                            Today
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap">
                        <span className="text-sm font-semibold text-foreground">
                          {formatTime12Hour(shift.start_time)} - {formatTime12Hour(shift.end_time)}
                        </span>
                        {label && <span style={{ color }}>· {label}</span>}
                        <span>· {grossShiftHours(shift.start_time, shift.end_time).toFixed(1)}h</span>
                      </div>
                    </div>
                    {canOfferUp(shift) && (
                      <div className="flex flex-col items-end justify-center gap-1 shrink-0">
                        <Button
                          size="xs"
                          variant="outline"
                          className="text-xs px-2"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOfferUp(shift);
                          }}
                        >
                          Offer Up
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          });
        })}
      </div>
    </div>
  );
}
