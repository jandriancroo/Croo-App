import { AlertCircle, CalendarOff, Clock } from "lucide-react";
import { DateTime } from "luxon";
import { formatTime12h } from "@/types/availability";
import { isTemporaryAvailabilityRequest } from "@/lib/temporaryAvailability";
import { QuickReview, QuickReviewPill, QuickReviewFooter, QuickReviewStoreLine } from "./QuickReviewStatus";
import { SchedulePopupErrorBoundary } from "./SchedulePopupErrorBoundary";

export interface TimeOffDetail {
  id?: string;
  request_type?: string;
  status?: string;
  time_scope?: string;
  start_time?: string | null;
  end_time?: string | null;
  start_date?: string;
  end_date?: string | null;
  notes?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  /** Store the request was submitted from (RC-147). */
  location_id?: string | null;
}

export function AvailabilityDetails({ lines }: { lines: string[] }) {
  return <div className="space-y-2">
    <div className="flex items-center gap-2 text-sm font-medium"><Clock className="h-4 w-4 text-muted-foreground" />Weekly Availability</div>
    <div className="text-sm text-muted-foreground whitespace-pre-line">{lines.join("\n")}</div>
  </div>;
}

export function TimeOffRequestDetails({ request }: { request: TimeOffDetail }) {
  // Temporary availability blocks (Spring Break etc.) have no approval step and carry their year,
  // so a range is never read as a yearly repeat.
  const isBlock = isTemporaryAvailabilityRequest(request);
  const dateLabel = (date: string) => DateTime.fromFormat(date, "yyyy-MM-dd").toFormat(isBlock ? "MMM d, yyyy" : "MMM d");
  return <SchedulePopupErrorBoundary label="time-off card"><QuickReview requestId={request.id} status={request.status} reviewedBy={request.reviewed_by} reviewedAt={request.reviewed_at} variant="desktop" disabled={isBlock} locationId={request.location_id} startDate={request.start_date} endDate={request.end_date}>
  <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <CalendarOff className="h-4 w-4 text-muted-foreground" />
      <span className="text-sm font-medium">{isBlock ? "Availability" : request.request_type === "time_off" ? "Time Off Request" : "Availability Request"}</span>
      {/* Status pill (never a tap target). Approvers get Approve / Deny at the bottom of the card. */}
      {!isBlock && <QuickReviewPill className="ml-auto" />}
    </div>
    <div className="flex items-center gap-2 text-sm text-muted-foreground"><Clock className="h-3.5 w-3.5 shrink-0" />
      {request.time_scope === "partial_day" && request.start_time && request.end_time
        ? `${formatTime12h(request.start_time)} - ${formatTime12h(request.end_time)}`
        : request.time_scope === "multi_day" && request.start_date && request.end_date
          ? `${dateLabel(request.start_date)} - ${dateLabel(request.end_date)}` : "Full day"}
    </div>
    {!isBlock && <QuickReviewStoreLine />}
    {request.notes && <div className="pt-2 border-t border-border flex items-start gap-2 text-sm text-muted-foreground"><AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" /><span>{request.notes}</span></div>}
    {!isBlock && <QuickReviewFooter />}
  </div>
  </QuickReview></SchedulePopupErrorBoundary>;
}