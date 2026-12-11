import { preferencesLink } from "@/components/availability/SchedulingPreferencesSection";
import { Link } from "react-router-dom";
import { ArrowRight, EyeOff } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  HOURS_STATUS_LABEL,
  hoursNote,
  hoursStatus,
  rangeBarGeometry,
  HOURS_STATUS_TEXT_CLASS,
  type HoursStatus,
} from "@/lib/scheduleMinMaxHours";

const PILL_CLASS: Record<HoursStatus, string> = {
  green: "bg-[#e3f8ea] text-[#1d9047] border-[#a8dcbb]",
  red: "bg-[#fde8e8] text-[#d31f1f] border-[#f3a6a6]",
  amber: "bg-[#fef3e2] text-[#a86a05] border-[#f0c375]",
  none: "bg-[#f0f1f4] text-[#49536b] border-[#d8dbe3]",
};
const DOT_CLASS: Record<HoursStatus, string> = {
  green: "bg-[#1d9047]",
  red: "bg-[#f42525]",
  amber: "bg-[#ce8509]",
  none: "bg-[#9aa1b2]",
};
const ZONE_CLASS: Record<HoursStatus, string> = {
  green: "bg-[#cdeed9]",
  red: "bg-[#f8d2d2]",
  amber: "bg-[#fbe6bf]",
  none: "bg-transparent",
};
const FILL_CLASS: Record<HoursStatus, string> = {
  green: "bg-[#1d9047]",
  red: "bg-[#f42525]",
  amber: "bg-[#ce8509]",
  none: "bg-muted-foreground",
};
const MARKER_CLASS: Record<HoursStatus, string> = {
  green: "border-[#1d9047]",
  red: "border-[#f42525]",
  amber: "border-[#ce8509]",
  none: "border-muted-foreground",
};

const LINK_CLASS =
  "inline-flex items-center gap-1.5 text-[#2f8b9d] font-semibold hover:underline underline-offset-2";

interface EmployeeHoursPopoverProps {
  profileId: string;
  name: string;
  roleLabel?: string | null;
  photoUrl?: string | null;
  scheduled: number;
  min: number | null;
  max: number | null;
  /** Same permission the Availability page uses to show Scheduling Preferences (canApproveRequests). */
  canSetMinMax: boolean;
  /** Same rule as access to /users (manager/admin and up). Hides the View profile footer otherwise. */
  canViewProfile: boolean;
  onViewProfile: () => void;
  /** RC-115: hide this employee's row on the grid for the current store + week (this browser only). Omit to hide the button. */
  onHideThisWeek?: () => void;
}

const hrs = (n: number) => (Math.round(n * 10) / 10).toString();

export function SetMinMaxLink({ profileId, className = "", arrow = true }: { profileId: string; className?: string; arrow?: boolean }) {
  return (
    <Link
      to={preferencesLink(profileId)}
      onClick={(e) => e.stopPropagation()}
      // Keep keyboard activation on the link itself; the row around it is the popover trigger.
      onKeyDown={(e) => e.stopPropagation()}
      className={`${LINK_CLASS} ${className}`}
      data-testid="set-min-max-link"
    >
      Set min max hours
      {arrow && <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
    </Link>
  );
}

export function EmployeeHoursPopover({
  profileId,
  name,
  roleLabel,
  photoUrl,
  scheduled,
  min,
  max,
  canSetMinMax,
  canViewProfile,
  onViewProfile,
  onHideThisWeek,
}: EmployeeHoursPopoverProps) {
  const status = hoursStatus(scheduled, min, max);
  const geo = rangeBarGeometry(scheduled, min, max);
  const note = hoursNote(scheduled, min, max);
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const ticksClose =
    geo.minPct !== null && geo.maxPct !== null && geo.maxPct - geo.minPct < 16;

  return (
    <div data-testid="employee-hours-popover" data-status={status}>
      <div className="flex items-center gap-3">
        <Avatar className="h-11 w-11">
          <AvatarImage src={photoUrl || undefined} />
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="text-lg font-bold leading-tight truncate">{name}</div>
          {roleLabel && <div className="text-sm text-muted-foreground truncate">{roleLabel}</div>}
        </div>
        <span
          className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold whitespace-nowrap ${PILL_CLASS[status]}`}
        >
          <span className={`h-2 w-2 rounded-full ${DOT_CLASS[status]}`} />
          {HOURS_STATUS_LABEL[status]}
        </span>
      </div>

      <hr className="my-3 border-border" />

      {status === "none" ? (
        <>
          <div className="flex items-baseline justify-between mb-3">
            <span className="text-sm font-semibold text-muted-foreground">Scheduled this week</span>
            <span className="text-xl font-bold">{scheduled.toFixed(1)} hrs</span>
          </div>
          <div className="rounded-xl border-2 border-dashed border-[#cfd3dc] bg-[#f6f7f9] dark:bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground leading-snug">
            <b className="text-foreground">No min or max weekly hours set.</b>
            {canSetMinMax ? (
              <div className="mt-1">
                <SetMinMaxLink profileId={profileId} />
              </div>
            ) : (
              <>
                <br />
                Add them in this person&rsquo;s Scheduling Preferences to color-code their hours here.
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Min / week</div>
              <div className="text-xl font-bold mt-0.5 tabular-nums">
                {min !== null ? hrs(min) : "—"}
                {min !== null && <small className="text-xs font-semibold text-muted-foreground ml-1">hrs</small>}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Max / week</div>
              <div className="text-xl font-bold mt-0.5 tabular-nums">
                {max !== null ? hrs(max) : "—"}
                {max !== null && <small className="text-xs font-semibold text-muted-foreground ml-1">hrs</small>}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Scheduled</div>
              <div className={`text-xl font-bold mt-0.5 tabular-nums ${HOURS_STATUS_TEXT_CLASS[status]}`}>
                {scheduled.toFixed(1)}
                <small className="text-xs font-semibold text-muted-foreground ml-1">hrs</small>
              </div>
            </div>
          </div>

          <div className="relative mt-5 mb-7 mx-1 h-2.5" data-testid="hours-range-bar">
            <div className="absolute inset-0 rounded-full bg-[#e9ebf0]" />
            {geo.minPct !== null && geo.maxPct !== null && (
              <div
                className={`absolute top-0 bottom-0 ${ZONE_CLASS[status]}`}
                style={{ left: `${geo.minPct}%`, width: `${Math.max(0, geo.maxPct - geo.minPct)}%` }}
              />
            )}
            <div
              className={`absolute top-0 bottom-0 left-0 rounded-full ${FILL_CLASS[status]}`}
              style={{ width: `${geo.scheduledPct}%` }}
            />
            <div
              className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-[3px] shadow ${MARKER_CLASS[status]}`}
              style={{ left: `${geo.scheduledPct}%` }}
            />
            {geo.minPct !== null && (
              <>
                <div className="absolute -top-1.5 h-5 w-[2px] -translate-x-1/2 rounded bg-[#3d455a]" style={{ left: `${geo.minPct}%` }} />
                <div className="absolute top-4 -translate-x-1/2 text-[11px] font-semibold text-muted-foreground whitespace-nowrap" style={{ left: `${geo.minPct}%` }}>
                  Min {hrs(min as number)}
                </div>
              </>
            )}
            {geo.maxPct !== null && (
              <>
                <div className="absolute -top-1.5 h-5 w-[2px] -translate-x-1/2 rounded bg-[#3d455a]" style={{ left: `${geo.maxPct}%` }} />
                <div
                  className={`absolute ${ticksClose ? "top-8" : "top-4"} -translate-x-1/2 text-[11px] font-semibold text-muted-foreground whitespace-nowrap`}
                  style={{ left: `${geo.maxPct}%` }}
                >
                  Max {hrs(max as number)}
                </div>
              </>
            )}
          </div>
          {note && <div className={`text-sm font-semibold ${HOURS_STATUS_TEXT_CLASS[status]}`}>{note}</div>}
        </>
      )}

      {(canViewProfile || onHideThisWeek) && (
        <div className="-mx-4 mt-3 border-t px-4 pt-3 flex items-center justify-between gap-3">
          {onHideThisWeek ? (
            <button
              type="button"
              onClick={onHideThisWeek}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground hover:underline underline-offset-2 whitespace-nowrap"
              title="Hide this row from your view for this week only. Shifts and labor totals stay the same."
              data-testid="hide-this-week-button"
            >
              <EyeOff className="h-4 w-4" aria-hidden />
              Hide this week
            </button>
          ) : (
            <span />
          )}
          {canViewProfile && (
            <button type="button" onClick={onViewProfile} className={`${LINK_CLASS} text-sm whitespace-nowrap`} data-testid="view-profile-link">
              View profile
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
