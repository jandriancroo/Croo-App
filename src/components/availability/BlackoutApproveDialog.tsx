// RC-147: "Approve anyway?" when any of the person's stores has a blackout in the request (warn only).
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
  const [hits, setHits] = useState<BlackoutHit[] | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setHits(null);
  };

  const confirmApprove = useCallback(
    async (request: { id?: string | null; start_date?: string | null; end_date?: string | null }) => {
      const found = await findBlackoutConflicts(request, currentLocation ? { id: currentLocation.id, name: currentLocation.name } : null);
      if (found.length === 0) return true;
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
            <AlertTriangle className="h-5 w-5 text-amber-500" /> Blackout date
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>{hits && <BlackoutWarningText hits={hits} />}</div>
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
