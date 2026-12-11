import { formatHours } from '@/lib/timeTracking/serverHours';
import { ReactNode, useState } from 'react';
import { OPEN_SHIFT_APPROVE_REASON } from '@/lib/timeTracking/punchBreaks';
import { Calendar, Check, Coffee } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/* ── Shared visual primitives for the Time / punch approval screen ─────────
   Presentation only. All data shaping stays in the calling views.        */

export interface PunchShiftTimes {
  clockIn: string | null;
  clockOut: string | null;
}

export interface PunchBreakInfo {
  scheduledLabel: string;
  start: string;
  end: string | null;
  minutes: number;
  isLong: boolean;
}

export type PunchFlagTone = 'warning' | 'danger' | 'info';

export interface PunchFlag {
  label: string;
  tone: PunchFlagTone;
  /** When set the chip is a button that opens this content in a popover (e.g. the edit history). */
  detail?: ReactNode;
}

export type PunchApproveState = 'approved' | 'pending' | 'open';

/* ── Group card ─────────────────────────────────────────────────────────── */

export function PunchGroupCard({ children }: { children: ReactNode }) {
  return <div className="punch-group-card">{children}</div>;
}

export function PunchGroupHeader({
  title,
  shortTitle,
  subtitle,
  shortSubtitle,
  approvedCount,
  totalCount,
  totalHours,
  totalSuffix,
  scheduledHours,
}: {
  title: string;
  /** Mobile-only abbreviated label, e.g. "Wed" for "Wednesday". */
  shortTitle?: string;
  subtitle?: string;
  /** Mobile-only abbreviated subtitle, e.g. "Sep 23" for "Sep 23, 2026". */
  shortSubtitle?: string;
  approvedCount: number;
  totalCount: number;
  /** Server hours; null shows a dash. */
  totalHours: number | null;
  /** e.g. "period total" when a filter is on (total still covers the whole card). */
  totalSuffix?: string | null;
  /** When set, shows "Sched X · Worked Y" instead of just the worked total. */
  scheduledHours?: number;
}) {
  const fullyApproved = totalCount > 0 && approvedCount === totalCount;
  return (
    <div className="punch-group-header">
      <div className="flex min-w-0 items-baseline gap-2">
        {shortTitle ? (
          <>
            <span className="truncate text-[16px] font-extrabold leading-tight text-foreground sm:hidden">{shortTitle}</span>
            <span className="hidden truncate text-[16px] font-extrabold leading-tight text-foreground sm:inline">{title}</span>
          </>
        ) : (
          <span className="truncate text-[16px] font-extrabold leading-tight text-foreground">{title}</span>
        )}
        {subtitle && (
          shortSubtitle ? (
            <>
              <span className="truncate text-[13px] font-semibold text-muted-foreground sm:hidden">{shortSubtitle}</span>
              <span className="hidden truncate text-[13px] font-semibold text-muted-foreground sm:inline">{subtitle}</span>
            </>
          ) : (
            <span className="truncate text-[13px] font-semibold text-muted-foreground">{subtitle}</span>
          )
        )}
      </div>
      <span className={`punch-num text-[13px] font-bold ${fullyApproved ? 'text-[hsl(var(--success))]' : 'text-muted-foreground'}`}>
        {approvedCount}/{totalCount}
      </span>
      <span
        className="punch-num inline-flex items-baseline text-[17px] font-extrabold leading-tight text-foreground whitespace-nowrap"
        title={scheduledHours != null ? `Scheduled ${scheduledHours.toFixed(1)} hrs · Worked ${formatHours(totalHours)} hrs` : undefined}
      >
        {scheduledHours != null && (
          <span className="mr-0.5 inline-flex items-center gap-1 text-[13px] font-semibold text-muted-foreground">
            <Calendar className="h-3.5 w-3.5 self-center" aria-label="Scheduled" />
            {scheduledHours.toFixed(1)}/
          </span>
        )}
        <span className={scheduledHours != null && totalHours != null && totalHours > scheduledHours + 0.25 ? 'text-destructive' : ''}>
          {formatHours(totalHours)}
        </span>
        <span className="ml-1 text-[12px] font-semibold text-muted-foreground">hrs{totalSuffix ? ` · ${totalSuffix}` : ''}</span>
      </span>
    </div>
  );
}

export function PunchWeekBand({
  label,
  hours,
  approvedCount,
  totalCount,
}: {
  label: string;
  hours: number | null;
  approvedCount?: number;
  totalCount?: number;
}) {
  return (
    <div className="punch-week-band">
      <span className="flex items-baseline gap-2">
        <span className="text-[13px] font-bold text-muted-foreground">{label}</span>
        {typeof approvedCount === 'number' && (
          <span className="punch-num text-[12px] font-semibold text-muted-foreground/80">
            {approvedCount}/{totalCount}
          </span>
        )}
      </span>
      <span className="punch-num text-[14px] font-extrabold text-foreground">{formatHours(hours)} hrs</span>
    </div>
  );
}

/* ── Small pieces ───────────────────────────────────────────────────────── */

/** Shown next to hours when the shift's end time is a server estimate (no clock-out). */
export function EstimatedBadge() {
  return (
    <span
      title="End time is estimated (no clock-out)"
      className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
    >
      Estimated
    </span>
  );
}

function ScheduledBadge({
  start,
  end,
  isTimeOff,
  isUnscheduled,
  showIcon,
}: {
  start: string | null;
  end: string | null;
  isTimeOff?: boolean;
  isUnscheduled?: boolean;
  showIcon?: boolean;
}) {
  if (isTimeOff) {
    return <span className="punch-badge">PTO</span>;
  }
  if (isUnscheduled) {
    return <span className="punch-badge text-muted-foreground">Not Scheduled</span>;
  }
  if (!start && !end) {
    return <span className="text-sm font-semibold text-muted-foreground">—</span>;
  }
  return (
    <span className="punch-badge punch-num">
      {start ?? '—'} → {end ?? '—'}
      {showIcon && <Calendar className="punch-badge-icon" />}
    </span>
  );
}

function ActualTimes({ shifts }: { shifts: PunchShiftTimes[] }) {
  if (shifts.length === 0) return <span className="text-sm font-semibold text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {shifts.map((s, i) => (
        <span key={i} className="punch-num punch-actual-line flex items-center gap-1 whitespace-nowrap text-[13px] font-bold">
          {shifts.length > 1 && <span className="text-[10px] font-medium text-muted-foreground">#{i + 1}</span>}
          <span className="text-[hsl(var(--clock-in))]">{s.clockIn ?? '—'}</span>
          <span className="punch-actual-arrow font-medium text-muted-foreground">→</span>
          <span className="text-[hsl(var(--clock-out))]">{s.clockOut ?? '—'}</span>
        </span>
      ))}
    </div>
  );
}

function BreakList({ breaks }: { breaks: PunchBreakInfo[] }) {
  if (breaks.length === 0) return <span className="text-sm font-semibold text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col gap-0.5">
      {breaks.map((b, i) => (
        <span
          key={i}
          className={`punch-num punch-break-line flex items-center gap-1 text-[14px] font-semibold ${
            b.isLong ? 'text-[hsl(var(--warning))]' : 'text-muted-foreground'
          }`}
        >
          <Coffee className="h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="punch-break-label whitespace-nowrap">{b.scheduledLabel}:</span>
          <span className="punch-break-times whitespace-nowrap">
            {b.start}
            {b.end && ` → ${b.end}`}
          </span>
          {b.end && <span className="punch-break-paren whitespace-nowrap opacity-70">({b.minutes}m)</span>}
        </span>
      ))}
    </div>
  );
}

function FlagChips({ flags }: { flags: PunchFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {flags.map((f, i) =>
        f.detail ? (
          <Popover key={i}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`punch-flag punch-flag--${f.tone} cursor-pointer underline decoration-dotted underline-offset-2`}
                aria-label={`${f.label} — tap to see the edits`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                {f.label}
              </button>
            </PopoverTrigger>
            {/* The popover renders in a portal but React events still bubble to the row: stop them. */}
            <PopoverContent
              align="start"
              className="w-80 max-h-80 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {f.detail}
            </PopoverContent>
          </Popover>
        ) : (
          <span key={i} className={`punch-flag punch-flag--${f.tone}`}>
            {f.label}
          </span>
        ),
      )}
    </div>
  );
}

/* ── Row ────────────────────────────────────────────────────────────────── */

export interface PunchRowProps {
  primary: string;
  secondary?: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  /** Additional scheduled shifts the same day (split shifts), stacked under the first. */
  scheduledExtra?: { start: string | null; end: string | null }[];
  scheduledIsTimeOff?: boolean;
  scheduledIsUnscheduled?: boolean;
  shifts: PunchShiftTimes[];
  breaks: PunchBreakInfo[];
  flags: PunchFlag[];
  hours: number | null;
  /** Server estimated this shift's end (forgotten clock-out): show an "Estimated" label. Display only. */
  estimated?: boolean;
  state: PunchApproveState;
  isApproving?: boolean;
  approvedLabel?: string;
  onRowClick?: () => void;
  onApprove?: () => void;
  onUnapprove?: () => void;
}

export function PunchRow({
  primary,
  secondary,
  scheduledStart,
  scheduledEnd,
  scheduledExtra = [],
  scheduledIsTimeOff,
  scheduledIsUnscheduled,
  shifts,
  breaks,
  flags,
  hours,
  estimated,
  state,
  isApproving,
  approvedLabel = 'Approved',
  onRowClick,
  onApprove,
  onUnapprove,
}: PunchRowProps) {
  const [sweeping, setSweeping] = useState(false);

  const handleApproveClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isApproving || state === 'open') return;
    if (state === 'approved') {
      onUnapprove?.();
      return;
    }
    setSweeping(true);
    window.setTimeout(() => setSweeping(false), 340);
    onApprove?.();
  };

  return (
    <div
      className={`punch-grid punch-row ${state === 'approved' ? 'is-approved' : ''} ${
        sweeping ? 'punch-sweep' : ''
      } ${isApproving ? 'is-busy' : ''}`}
      onClick={onRowClick}
      role="button"
      tabIndex={0}
    >
      {/* Mobile body — stacked lines in fixed column order */}
      <div className="punch-cell punch-mobile-body punch-only-narrow">
        <div className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="punch-m-primary truncate text-[16px] font-bold text-foreground">{primary}</span>
            {secondary && <span className="punch-num punch-m-secondary shrink-0 text-[13px] font-semibold text-muted-foreground">{secondary}</span>}
          </span>
          <span className="punch-num punch-m-hours shrink-0 text-[16px] font-bold text-foreground">{formatHours(hours)}{estimated && <EstimatedBadge />}</span>
        </div>
        <div className="mt-1 punch-mobile-badge">
          <div className="flex flex-col items-start gap-1">
            <ScheduledBadge start={scheduledStart} end={scheduledEnd} isTimeOff={scheduledIsTimeOff} isUnscheduled={scheduledIsUnscheduled} showIcon />
            {scheduledExtra.map((x, i) => <ScheduledBadge key={i} start={x.start} end={x.end} showIcon />)}
          </div>
        </div>
        <div className="mt-1 punch-mobile-indent">
          <ActualTimes shifts={shifts} />
        </div>
        <div className="mt-0.5 punch-mobile-indent">
          <BreakList breaks={breaks} />
        </div>
        {flags.length > 0 && (
          <div className="mt-1 punch-mobile-indent">
            <FlagChips flags={flags} />
          </div>
        )}
      </div>

      {/* Employee / Date */}
      <div className="punch-cell punch-from-md">
        <span className="truncate text-[16px] font-bold text-foreground">{primary}</span>
        {secondary && <span className="punch-num ml-1 text-[14px] font-semibold text-muted-foreground">{secondary}</span>}
      </div>

      {/* Scheduled */}
      <div className="punch-cell punch-from-md">
        <div className="flex flex-col items-start gap-1">
          <ScheduledBadge start={scheduledStart} end={scheduledEnd} isTimeOff={scheduledIsTimeOff} isUnscheduled={scheduledIsUnscheduled} />
          {scheduledExtra.map((x, i) => <ScheduledBadge key={i} start={x.start} end={x.end} />)}
        </div>
      </div>

      {/* Actual */}
      <div className="punch-cell punch-from-md">
        <ActualTimes shifts={shifts} />
      </div>

      {/* Breaks (+ flags merged on tablet) */}
      <div className="punch-cell punch-from-md punch-breaks-cell">
        <BreakList breaks={breaks} />
        <div className="punch-below-lg">
          <FlagChips flags={flags} />
        </div>
      </div>

      {/* Flags (desktop only) */}
      <div className="punch-cell punch-from-lg">
        <FlagChips flags={flags} />
      </div>

      {/* Hours */}
      <div className="punch-cell punch-from-md justify-end">
        <span className="punch-num text-[16px] font-bold text-foreground">{formatHours(hours)}{estimated && <EstimatedBadge />}</span>
      </div>

      {/* Approve — full-height last column */}
      <button
        type="button"
        onClick={handleApproveClick}
        disabled={state === 'open' || isApproving}
        title={state === 'open' ? OPEN_SHIFT_APPROVE_REASON : undefined}
        aria-label={state === 'open' ? OPEN_SHIFT_APPROVE_REASON : undefined}
        className={`punch-approve ${state === 'approved' ? 'is-approved' : ''} ${
          state === 'open' ? 'is-open' : ''
        }`}
      >
        {state === 'open' ? (
          <span className="text-center text-[10px] font-bold leading-tight text-muted-foreground">No<br />clock-out</span>
        ) : (
          <>
            <span className="punch-tick">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            <span className="punch-approve-label">{state === 'approved' ? approvedLabel : 'Approve'}</span>
          </>
        )}
      </button>
    </div>
  );
}
