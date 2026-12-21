// RC-147: "Approve anyway?" when any of the person's stores has a blackout in the request (warn only).
// RC-166: same dialog also warns when the request overlaps the person's other time off or shifts at any of
// their stores (0166; warn only).
import { useCallback, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLocation } from "@/hooks/useLocation";
import { blackoutLines, findBlackoutConflicts, type BlackoutHit } from "@/lib/timeOffBlackouts";
import { findTimeOffOverlaps, overlapLines, type OverlapHit } from "@/lib/timeOffOverlaps";

export function OverlapWarningText({ hits }: { hits: OverlapHit[] }) {
  return (
    <span className="block space-y-1" data-overlap-warning>
      <span className="block">This request overlaps:</span>
      {overlapLines(hits).map((line) => (
        <span key={line} className="block font-medium text-foreground">{line}</span>
      ))}
      <span className="block">You can still approve it.</span>
    </span>
  );
}

export interface ApprovalWarnings {
  blackouts: BlackoutHit[];
  overlaps: OverlapHit[];
}

/** Blackouts (RC-147) + overlaps (RC-166) for one request; both fail soft to "none". */
export async function findApprovalWarnings(
  request: { id?: string | null; start_date?: string | null; end_date?: string | null },
  currentLocation: { id: string; name: string } | null | undefined,
): Promise<ApprovalWarnings> {
  const [blackouts, overlaps] = await Promise.all([
    findBlackoutConflicts(request, currentLocation).catch(() => [] as BlackoutHit[]),
    findTimeOffOverlaps(request, currentLocation).catch(() => [] as OverlapHit[]),
  ]);
  return { blackouts, overlaps };
}

export const hasApprovalWarnings = (w: ApprovalWarnings | null | undefined) =>
  !!w && (w.blackouts.length > 0 || w.overlaps.length > 0);

export function approvalWarningTitle(w: ApprovalWarnings): string {
  if (w.blackouts.length > 0 && w.overlaps.length > 0) return "Check before approving";
  return w.blackouts.length > 0 ? "Blackout date" : "Overlaps other time off or shifts";
}

export function BlackoutWarningText({ hits }: { hits: BlackoutHit[] }) {
  return (
    <span className="block space-y-1" data-blackout-warning>
      <span className="block">This request falls on a blackout date:</span>
      {blackoutLines(hits).map((line) => (
        <span key={line} className="block font-medium text-foreground">{line}</span>
      ))}
      <span className="block">You can still approve it.</span>
    </span>
  );
}

/** confirmApprove(request) resolves true when there's no blackout or the manager taps "Approve anyway". */
export function useBlackoutApprovalGuard() {
  const { currentLocation } = useLocation();
  const [hits, setHits] = useState<ApprovalWarnings | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setHits(null);
  };

  const confirmApprove = useCallback(
    async (request: { id?: string | null; start_date?: string | null; end_date?: string | null }) => {
      const found = await findApprovalWarnings(request, currentLocation ? { id: currentLocation.id, name: currentLocation.name } : null);
      if (!hasApprovalWarnings(found)) return true;
      return new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setHits(found);
      });
    },
    [currentLocation],
  );

  const blackoutDialog = (
    <AlertDialog open={!!hits} onOpenChange={(open) => { if (!open) finish(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> {hits ? approvalWarningTitle(hits) : "Blackout date"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              {hits && hits.blackouts.length > 0 && <BlackoutWarningText hits={hits.blackouts} />}
              {hits && hits.overlaps.length > 0 && <OverlapWarningText hits={hits.overlaps} />}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => finish(true)}>Approve anyway</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmApprove, blackoutDialog };
}
