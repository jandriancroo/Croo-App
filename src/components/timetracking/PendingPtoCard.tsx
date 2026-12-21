// RC-166 item 7 (Jordan, Dec 15 2026): at pay period close-out, list PENDING paid time-off requests tied to this
// store with days in the period, with Approve / Deny right there. Approve warns first (blackouts at any of the
// person's stores + overlaps with their other time off / shifts), warn only. Writes go through
// reviewAvailabilityRequest (decide_time_off_request, falls back to the direct update before 0163).
// Heads-up only: pending paid time off does not stop the close.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { reviewAvailabilityRequest, type ReviewDecision } from "@/lib/availabilityRequestReview";
import { canReviewRequest, reviewChainErrorMessage, reviewHint, useAvailabilityReviewPermissions } from "@/lib/availabilityReviewChain";
import { PAID_TIME_OFF_TYPES } from "@/lib/paidTimeOffEligibility";
import { requestDays, blackoutLines } from "@/lib/timeOffBlackouts";
import { overlapLines } from "@/lib/timeOffOverlaps";
import { findApprovalWarnings, hasApprovalWarnings, type ApprovalWarnings } from "@/components/availability/BlackoutApproveDialog";

export interface PendingPtoRow {
  id: string;
  user_id: string;
  start_date: string;
  end_date: string | null;
  request_type: string;
  hours_requested: number | null;
  name: string;
}

/** Pending paid requests at this store with at least one day inside [start, end]. */
export function pendingPtoInPeriod<T extends { start_date: string; end_date: string | null }>(rows: T[], start: string, end: string): T[] {
  return rows.filter((r) => requestDays(r.start_date, r.end_date).some((d) => d >= start && d <= end));
}

const fmtDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fmtRange = (s: string, e: string | null) => (e && e !== s ? fmtDay(s) + " – " + fmtDay(e) : fmtDay(s));

export function PendingPtoCard({
  locationId, locationName, start, end, names, onChanged,
}: {
  locationId: string;
  locationName?: string | null;
  start: string;
  end: string;
  names: Record<string, string>;
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [warn, setWarn] = useState<{ id: string; w: ApprovalWarnings } | null>(null);
  const key = ["close-period-pending-pto", locationId, start, end];

  const { data: rows = [] } = useQuery({
    queryKey: key,
    queryFn: async (): Promise<PendingPtoRow[]> => {
      const { data, error } = await supabase
        .from("availability_requests")
        .select("id, user_id, start_date, end_date, request_type, hours_requested, profiles!availability_requests_user_id_fkey(full_name)")
        .eq("location_id", locationId)
        .eq("status", "pending")
        .in("request_type", [...PAID_TIME_OFF_TYPES])
        .lte("start_date", end)
        .order("start_date");
      if (error || !data) return [];
      return pendingPtoInPeriod(data as any[], start, end).map((r: any) => ({
        id: r.id, user_id: r.user_id, start_date: r.start_date, end_date: r.end_date, request_type: r.request_type,
        hours_requested: r.hours_requested, name: names[r.user_id] || r.profiles?.full_name || "Team member",
      }));
    },
    enabled: !!locationId && !!start && !!end,
  });

  const permissions = useAvailabilityReviewPermissions(rows.map((r) => r.id), rows.length > 0);

  if (rows.length === 0) return null;

  const decide = async (row: PendingPtoRow, next: ReviewDecision, force = false) => {
    if (busy) return;
    setBusy(row.id);
    try {
      if (next === "approved" && !force) {
        const w = await findApprovalWarnings({ id: row.id, start_date: row.start_date, end_date: row.end_date }, { id: locationId, name: locationName || "This store" });
        if (hasApprovalWarnings(w)) {
          setWarn({ id: row.id, w });
          return;
        }
      }
      setWarn(null);
      await reviewAvailabilityRequest(row.id, next, { decisionLocationId: locationId });
      toast.success("Request " + next);
      await qc.invalidateQueries({ queryKey: key });
      onChanged?.();
    } catch (error) {
      console.error("Error updating status:", error);
      toast.error(reviewChainErrorMessage(error) ?? "Failed to update status");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-2" data-testid="pending-pto-card">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <CalendarClock className="h-4 w-4" /> Pending paid time off · won't stop the close ({rows.length})
      </h3>
      {rows.map((r) => {
        const allowed = canReviewRequest(permissions, r.id);
        const hint = reviewHint(permissions, r.id);
        const w = warn?.id === r.id ? warn.w : null;
        return (
          <div key={r.id} className="rounded-md border p-3 space-y-2" data-testid="pending-pto-row">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm">
                <div><span className="font-medium">{r.name}</span> <span className="text-muted-foreground">{fmtRange(r.start_date, r.end_date)}</span></div>
                <div className="text-xs text-muted-foreground">Paid · {Number(r.hours_requested || 0)} h requested</div>
              </div>
              {allowed && !w && (
                <div className="flex gap-2">
                  <Button size="sm" disabled={!!busy} onClick={() => decide(r, "approved")}>Approve</Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decide(r, "denied")}>Deny</Button>
                </div>
              )}
            </div>
            {!allowed && hint && <div className="text-xs text-muted-foreground">{hint}</div>}
            {w && (
              <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 space-y-1" data-testid="pending-pto-warning">
                {w.blackouts.length > 0 && (<><div className="font-medium">Blackout date. You can still approve it.</div>{blackoutLines(w.blackouts).map((l) => <div key={l}>{l}</div>)}</>)}
                {w.overlaps.length > 0 && (<><div className="font-medium">Overlaps other time off or shifts. You can still approve it.</div>{overlapLines(w.overlaps).map((l) => <div key={l}>{l}</div>)}</>)}
                <div className="flex gap-2 pt-1">
                  <Button size="sm" disabled={!!busy} onClick={() => decide(r, "approved", true)}>Approve anyway</Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setWarn(null)}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
