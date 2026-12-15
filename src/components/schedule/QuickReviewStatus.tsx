// Quick approve / deny from the schedule pop-up cards (Ryan, Dec 14 2026, Jordan's approved design).
// For users who can approve THIS pending request, the card opens with green Approve and red Deny
// already visible on a bottom row under a divider. The Pending pill is never a tap target; no chevron,
// no toggle. After a decision the card is read-only: status pill (green Approved / red Denied) plus a
// small gray "Approved by <first name last initial> · <Mon D>" line. Quick approvals only; no edit
// controls here, edits stay on the Availability page.
//
// Who sees the buttons: the same checks the Availability page uses.
//   1. canApproveRequests (manager and up; scheduling / shift managers are false), and
//   2. the server's approval-chain answer for THAT request (availability_review_permissions, migration 0155).
// An unknown answer (still loading, or the check failed) shows NO buttons, so nobody the chain blocks
// ever gets them by default. The write is the Availability page's own status write (reviewAvailabilityRequest).

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { DateTime } from "luxon";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import {
  useAvailabilityReviewPermissions,
  reviewChainErrorMessage,
} from "@/lib/availabilityReviewChain";
import { reviewAvailabilityRequest, type ReviewDecision } from "@/lib/availabilityRequestReview";
import { useLocation } from "@/hooks/useLocation";
import { fetchTimeOffStoreInfo, submittedAtLabel } from "@/lib/multiStoreTimeOff";
import { blackoutLines, findBlackoutConflicts, type BlackoutHit } from "@/lib/timeOffBlackouts";
import { findTimeOffOverlaps, overlapLines, type OverlapHit } from "@/lib/timeOffOverlaps";

export type QuickReviewVariant = "desktop" | "mobile";

export interface QuickReviewStatusProps {
  requestId?: string;
  status?: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  variant: QuickReviewVariant;
  /** Temporary availability blocks have no approval step; they never get buttons. */
  disabled?: boolean;
  /** Extra classes for the pill wrapper (e.g. ml-auto on desktop). */
  className?: string;
  /** RC-147: store the request was submitted from; a different store than the one viewed gets a label. */
  locationId?: string | null;
  /** RC-147 blackout check fallback (this store's blackout dates) needs the request's dates. */
  startDate?: string | null;
  endDate?: string | null;
}

const DESKTOP_PILL = "text-xs font-medium px-2 py-0.5 rounded-full";
const DESKTOP_TONE: Record<string, string> = {
  pending: "bg-[hsl(var(--warning-soft))] text-[hsl(var(--warning))]",
  approved: "bg-[hsl(var(--success-soft))] text-[hsl(var(--success))]",
  denied: "bg-destructive/10 text-destructive",
};
const MOBILE_BADGE = "text-xs px-2.5 py-1 rounded-full";
const MOBILE_TONE: Record<string, string> = {
  pending: "border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
  approved: "border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
  denied: "border-red-300 bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
};

function label(variant: QuickReviewVariant, status: string) {
  if (status === "approved") return "Approved";
  if (status === "denied") return "Denied";
  return variant === "mobile" ? "Pending Approval" : "Pending";
}

/** "Desiree Martinez" -> "Desiree M"; single names stay as they are. */
export function shortReviewerName(fullName: unknown): string | null {
  // Defensive: never assume the cached value is a string (a shared query key once handed this a
  // profile row object, and .trim() threw, blanking the schedule). Accept a string or { full_name }.
  const raw = typeof fullName === "string"
    ? fullName
    : fullName && typeof fullName === "object" && typeof (fullName as { full_name?: unknown }).full_name === "string"
      ? ((fullName as { full_name: string }).full_name)
      : "";
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  return parts[0] + " " + parts[parts.length - 1].charAt(0).toUpperCase();
}

interface QuickReviewState {
  variant: QuickReviewVariant;
  shown: string;
  showPill: boolean;
  byline: string | null;
  showButtons: boolean;
  saving: boolean;
  decide: (next: ReviewDecision, force?: boolean) => void;
  /** RC-147: blackout dates found when Approve was tapped; the approver must confirm or cancel. */
  blackoutHits: BlackoutHit[] | null;
  /** RC-166: other time off / shifts the request overlaps (any of the person's stores). Shown with the blackouts. */
  overlapHits: OverlapHit[] | null;
  cancelBlackout: () => void;
  className?: string;
  /** RC-147: "Submitted at Sewell" for a request from another of the person's stores. */
  storeLine: string | null;
}
const QuickReviewContext = createContext<QuickReviewState | null>(null);

/**
 * Wrap a pop-up card in this, then place <QuickReviewPill/> in the header row and
 * <QuickReviewFooter/> at the bottom of the card (buttons / approver line).
 */
export function QuickReview({
  requestId, status, reviewedBy, reviewedAt, variant, disabled = false, className, locationId, startDate, endDate, children,
}: QuickReviewStatusProps & { children: ReactNode }) {
  const state = useQuickReviewState({ requestId, status, reviewedBy, reviewedAt, variant, disabled, className, locationId, startDate, endDate });
  return <QuickReviewContext.Provider value={state}>{children}</QuickReviewContext.Provider>;
}

export function QuickReviewPill({ className }: { className?: string }) {
  const s = useContext(QuickReviewContext);
  if (!s || !s.showPill) return null;
  const text = label(s.variant, s.shown);
  const pill = s.variant === "mobile" ? (
    <Badge variant="outline" className={cn(MOBILE_BADGE, MOBILE_TONE[s.shown] ?? MOBILE_TONE.approved)} data-quick-review-pill>{text}</Badge>
  ) : (
    <span className={cn(DESKTOP_PILL, DESKTOP_TONE[s.shown] ?? DESKTOP_TONE.pending)} data-quick-review-pill>{text}</span>
  );
  return <span className={cn("inline-flex", className ?? s.className)}>{pill}</span>;
}

/** RC-147: "Submitted at <Store>" line; renders nothing for this store's own requests. */
export function QuickReviewStoreLine({ className }: { className?: string }) {
  const s = useContext(QuickReviewContext);
  if (!s || !s.storeLine) return null;
  return <div className={cn("text-xs text-muted-foreground italic", className)} data-quick-review-store>{s.storeLine}</div>;
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
const STOP_CELL_TAP = {
  onClick: stop,
  onPointerDown: stop,
  onMouseDown: stop,
  onTouchStart: stop,
  onTouchEnd: stop,
};

const ACTION_BTN = "flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 transition-colors";

export function QuickReviewFooter() {
  const s = useContext(QuickReviewContext);
  if (!s) return null;
  return (
    <>
      {s.byline && (
        <div className="text-[11px] text-muted-foreground" data-quick-review-byline>{s.byline}</div>
      )}
      {s.showButtons && (s.blackoutHits || s.overlapHits) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800/50 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 space-y-1"
          data-quick-review-blackout {...STOP_CELL_TAP}>
          {s.blackoutHits && (
            <>
              <div className="font-medium">Blackout date. You can still approve it.</div>
              {blackoutLines(s.blackoutHits).map((line) => <div key={line}>{line}</div>)}
            </>
          )}
          {s.overlapHits && (
            <div data-quick-review-overlap className="space-y-1">
              <div className="font-medium">Overlaps other time off or shifts. You can still approve it.</div>
              {overlapLines(s.overlapHits).map((line) => <div key={line}>{line}</div>)}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button type="button" disabled={s.saving} onClick={() => s.decide("approved", true)}
              className={cn(ACTION_BTN, "bg-green-600 hover:bg-green-700 active:bg-green-800 py-1.5")}>Approve anyway</button>
            <button type="button" disabled={s.saving} onClick={s.cancelBlackout}
              className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-semibold text-foreground">Cancel</button>
          </div>
        </div>
      )}
      {s.showButtons && !s.blackoutHits && !s.overlapHits && (
        // The desktop card is portaled, but React events still bubble up to the schedule cell, whose
        // tap handler / Smart Tap trigger would treat this click as the cell's "second tap".
        <div className="pt-3 border-t border-border flex items-center gap-2" data-quick-review-actions {...STOP_CELL_TAP}>
          <button type="button" disabled={s.saving} onClick={() => s.decide("approved")}
            className={cn(ACTION_BTN, "bg-green-600 hover:bg-green-700 active:bg-green-800")}>
            <Check className="h-4 w-4" aria-hidden="true" /> Approve
          </button>
          <button type="button" disabled={s.saving} onClick={() => s.decide("denied")}
            className={cn(ACTION_BTN, "bg-red-600 hover:bg-red-700 active:bg-red-800")}>
            <X className="h-4 w-4" aria-hidden="true" /> Deny
          </button>
        </div>
      )}
    </>
  );
}

function useQuickReviewState({ requestId, status, reviewedBy, reviewedAt, variant, disabled = false, className, locationId, startDate, endDate }: QuickReviewStatusProps): QuickReviewState {
  const { canApproveRequests } = useUserRole();
  const { currentLocation, locations: myLocations } = useLocation();
  const fromOtherStore = !!locationId && !!currentLocation?.id && locationId !== currentLocation.id;
  const { timezone } = useLocationTimezone();
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<{ status: ReviewDecision; by: string | null; at: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [blackoutHits, setBlackoutHits] = useState<BlackoutHit[] | null>(null);
  const [overlapHits, setOverlapHits] = useState<OverlapHit[] | null>(null);
  const decidedRef = useRef(false);

  const shown = decision?.status ?? status ?? "";
  const isPending = shown === "pending";
  const isDecided = shown === "approved" || shown === "denied";

  // Ask the server only when this card is pending and the role could approve at all.
  const askServer = !disabled && !!requestId && isPending && canApproveRequests;
  const permissions = useAvailabilityReviewPermissions(requestId ? [requestId] : [], askServer);
  const serverAllows = !!permissions && !!requestId && permissions[requestId]?.canReview === true;
  const showButtons = askServer && serverAllows;

  const reviewerId = decision ? decision.by : reviewedBy ?? null;
  const reviewedWhen = decision ? decision.at : reviewedAt ?? null;
  const { data: reviewerName } = useQuery({
    // Own key: ['profile-name', id] is also used by useScheduleData, which stores the profile ROW
    // { full_name } there. Sharing it made this card read an object (Dec 15 blank-screen bug).
    queryKey: ["quick-review-reviewer-name", reviewerId],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("full_name").eq("id", reviewerId!).maybeSingle();
      return data?.full_name ?? null;
    },
    enabled: isDecided && !!reviewerId,
    staleTime: Infinity,
  });

  // Refresh the schedule grid / mobile day strip once the card closes after a decision, so a denied
  // request's card stays on screen long enough to show "Denied" (denied requests leave the schedule).
  useEffect(() => {
    return () => {
      if (decidedRef.current) queryClient.invalidateQueries({ queryKey: ["schedule"] });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const decide = async (next: ReviewDecision, force = false) => {
    if (!requestId || saving) return;
    setSaving(true);
    // RC-147: warn (never block) when any of the person's stores has a blackout in the request.
    // RC-166: same box also lists overlaps with the person's other time off / shifts at any store (warn only).
    if (next === "approved" && !force) {
      const here = currentLocation ? { id: currentLocation.id, name: currentLocation.name } : null;
      const [hits, overlaps] = await Promise.all([
        findBlackoutConflicts({ id: requestId, start_date: startDate, end_date: endDate }, here),
        findTimeOffOverlaps({ id: requestId }, here),
      ]);
      if (hits.length > 0 || overlaps.length > 0) {
        setBlackoutHits(hits.length > 0 ? hits : null);
        setOverlapHits(overlaps.length > 0 ? overlaps : null);
        setSaving(false);
        return;
      }
    }
    setBlackoutHits(null);
    setOverlapHits(null);
    try {
      // RC-147: records the store this manager is in (0163); the server checks they can access it.
      const reviewerId = await reviewAvailabilityRequest(requestId, next, { decisionLocationId: currentLocation?.id ?? null });
      queryClient.invalidateQueries({ queryKey: ["time-off-store-info", requestId] });
      decidedRef.current = true;
      setDecision({ status: next, by: reviewerId ?? null, at: new Date().toISOString() });
      toast.success("Request " + next);
    } catch (error: any) {
      console.error("Error updating status:", error);
      toast.error(reviewChainErrorMessage(error) ?? "Failed to update status");
      // Stays pending with the buttons, so the approver can try again or close.
    } finally {
      setSaving(false);
    }
  };

  // Desktop only ever showed Pending / Approved pills; keep that for other statuses.
  const showPill = variant === "mobile" || isPending || isDecided;

  // RC-147 store names (0163 time_off_request_store_info). Only asked when needed; null = not available.
  const { data: storeInfo } = useQuery({
    queryKey: ["time-off-store-info", requestId],
    queryFn: () => fetchTimeOffStoreInfo([requestId!]),
    enabled: !disabled && !!requestId && (fromOtherStore || isDecided),
    staleTime: 60 * 1000,
  });
  const info = requestId ? storeInfo?.[requestId] : undefined;
  const storeLine = disabled ? null : submittedAtLabel(locationId, currentLocation?.id, {
    serverName: info?.submittedLocationName,
    myLocations,
  });

  const storeInfoForByline = info;

  let byline: string | null = null;
  if (isDecided && reviewedWhen) {
    const when = DateTime.fromISO(reviewedWhen, { zone: "utc" }).setZone(timezone || "America/Los_Angeles");
    const name = shortReviewerName(reviewerName);
    const verb = shown === "approved" ? "Approved" : "Denied";
    // RC-147: "Approved at Sewell by Desiree M · Dec 14" once the decision store is known (0162/0163 audit).
    const decidedAt = storeInfoForByline?.decidedAction === shown ? storeInfoForByline.decisionLocationName : null;
    if (when.isValid) byline = verb + (decidedAt ? " at " + decidedAt : "") + (name ? " by " + name : "") + " · " + when.toFormat("MMM d");
  }

  return {
    variant, shown, showPill, byline, showButtons, saving, decide, className, storeLine,
    blackoutHits, overlapHits, cancelBlackout: () => { setBlackoutHits(null); setOverlapHits(null); },
  };
}
