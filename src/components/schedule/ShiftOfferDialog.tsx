import { useState, useEffect } from "react";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DateTime } from "luxon";
import { useQueryClient } from "@tanstack/react-query";
import { cancelShiftOffer, OPEN_SHIFT_OFFERS_KEY, assignFlags, loadAssignCandidates, loadOfferShift, type AssignCandidate } from "@/lib/shiftMarketplace";
import { offerShiftDirect, offerTargetCandidates, type OfferTarget } from "@/lib/directShiftOffer";
import { CancelShiftOfferDialog } from "@/components/schedule/ShiftMarketplaceDialogs";

interface ShiftOfferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shift: any;
  onOfferCreated?: () => void;
}

export function ShiftOfferDialog({ open, onOpenChange, shift, onOfferCreated }: ShiftOfferDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingOffer, setExistingOffer] = useState<any>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [claimCount, setClaimCount] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  // Pool (today's flow, preselected) or one specific person.
  const [target, setTarget] = useState<OfferTarget>("pool");
  const [crew, setCrew] = useState<AssignCandidate[] | null>(null);
  const [crewError, setCrewError] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const ownerId: string | null = shift?.user_id ?? null;

  // Check if shift is already offered
  useEffect(() => {
    const checkExistingOffer = async () => {
      if (!shift?.id) return;

      const { data, error } = await supabase
        .from("shift_offers")
        .select("*")
        .eq("shift_id", shift.id)
        .in("status", ["available", "claimed"])
        .order("created_at", { ascending: true })
        .limit(1);

      if (error) {
        console.error("[ShiftOfferDialog] checkExistingOffer error", { shiftId: shift.id, error });
        setExistingOffer(null);
        return;
      }

      const found = data?.[0] ?? null;
      setExistingOffer(found);
      if (found) {
        const { count } = await supabase
          .from("shift_offer_claims")
          .select("id", { count: "exact", head: true })
          .eq("shift_offer_id", found.id);
        setClaimCount(count ?? 0);
      } else {
        setClaimCount(0);
      }
    };

    if (open) {
      setConfirmCancel(false);
      setTarget("pool");
      setPickedId(null);
      setCrew(null);
      setCrewError(null);
      checkExistingOffer();
      supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null));
    }
  }, [open, shift?.id]);

  // "One person" list = the same store crew list the manager Assign picker uses (availability / sixth day flags included).
  useEffect(() => {
    if (!open || target !== "direct" || crew || !shift?.id) return;
    let live = true;
    (async () => {
      try {
        const s = await loadOfferShift(shift.id);
        const list = await loadAssignCandidates(s);
        if (live) setCrew(offerTargetCandidates(list, ownerId ?? s.user_id));
      } catch (e: any) {
        if (live) setCrewError(e?.message || "Could not load the crew");
      }
    })();
    return () => { live = false; };
  }, [open, target, crew, shift?.id, ownerId]);

  const picked = crew?.find((c) => c.id === pickedId) ?? null;

  const handleCancelOffer = async () => {
    if (!existingOffer) return;
    setIsSubmitting(true);
    try {
      await cancelShiftOffer(existingOffer.id);
      toast.success("Shift offer cancelled");
      setConfirmCancel(false);
      setExistingOffer(null);
      await queryClient.invalidateQueries({ queryKey: [OPEN_SHIFT_OFFERS_KEY] });
      onOfferCreated?.();
      onOpenChange(false);
    } catch (error: any) {
      toast.error(error?.message || "Could not cancel this offer");
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(":");
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${minutes}${ampm}`;
  };

  const handleOfferUp = async () => {
    setIsSubmitting(true);
    try {
      console.log("[ShiftOfferDialog] handleOfferUp start", {
        shiftId: shift?.id,
        locationId: shift?.location_id,
      });

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Not authenticated");

      // Resolve owner + location from the database (callers don't always pass location_id).
      const { data: shiftRow, error: shiftRowError } = await supabase
        .from("scheduled_shifts")
        .select("user_id, schedules(location_id)")
        .eq("id", shift.id)
        .single();
      if (shiftRowError) throw shiftRowError;
      const offeredByUserId: string | null = (shift as any)?.user_id ?? shiftRow.user_id;
      const locationId: string | undefined = shift.location_id || (shiftRow as any)?.schedules?.location_id;
      if (!locationId) throw new Error("Couldn't find this shift's store");

      // Check if this shift is already offered to prevent duplicates
      const { data: existingOffers, error: existingOfferError } = await supabase
        .from("shift_offers")
        .select("id,status")
        .eq("shift_id", shift.id)
        .in("status", ["available", "claimed"])
        .order("created_at", { ascending: true })
        .limit(1);

      if (existingOfferError) throw existingOfferError;

      if (existingOffers?.length) {
        toast.error("This shift is already in the marketplace");
        return;
      }

      if (target === "direct") {
        if (!pickedId) {
          toast.error("Pick a person to offer this shift to");
          return;
        }
        // One checked database call: creates the direct offer and pings only that person.
        await offerShiftDirect(shift.id, pickedId);
        await queryClient.invalidateQueries({ queryKey: [OPEN_SHIFT_OFFERS_KEY] });
        toast.success(`Shift offered to ${picked?.name.split(" ")[0] ?? "them"}`);
        onOfferCreated?.();
        onOpenChange(false);
        return;
      }

      // Create shift offer
      const { data: newOffer, error: offerError } = await supabase
        .from("shift_offers")
        .insert({
          shift_id: shift.id,
          offered_by_user_id: offeredByUserId,
          status: "available",
        })
        .select()
        .single();

      if (offerError) throw offerError;
      // The offer shows up as a card in the feed's Shift Swaps bar (useOpenShiftOffers); no chat post.

      toast.success("Shift offered up successfully!");
      onOfferCreated?.();
      onOpenChange(false);
    } catch (error: any) {
      console.error("[ShiftOfferDialog] Error offering shift", {
        error,
        message: error?.message,
        details: error?.details,
        hint: error?.hint,
        code: error?.code,
      });
      toast.error(error?.message ? `Failed to offer shift: ${error.message}` : "Failed to offer shift");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AppDialogContent>
        <AppDialogHeader>
          <DialogTitle>Offer Up Shift</DialogTitle>
          <DialogDescription>
            {target === "direct"
              ? "Only the person you pick, you, and managers will see this offer."
              : "This will make your shift available for other team members to claim from the feed."}
          </DialogDescription>
        </AppDialogHeader>
        <AppDialogBody>
        
        {existingOffer && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              This shift is already offered up in the marketplace.
            </AlertDescription>
          </Alert>
        )}
        
        {!existingOffer && (
          <div className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1" role="radiogroup" aria-label="Offer to">
            {([["pool", "Pool"], ["direct", "One person"]] as [OfferTarget, string][]).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={target === v}
                data-plain=""
                onClick={() => setTarget(v)}
                className={`h-9 rounded-full text-sm font-semibold ${target === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="py-4 space-y-2">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Position:</span>
            <span className="font-medium">{shift?.template?.position || "N/A"}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Date:</span>
            <span className="font-medium">
              {shift?.shift_date ? DateTime.fromFormat(shift.shift_date, "yyyy-MM-dd").toFormat("M/d/yyyy") : "N/A"}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Time:</span>
            <span className="font-medium">
              {shift?.start_time && shift?.end_time 
                ? `${formatTime(shift.start_time)} - ${formatTime(shift.end_time)}`
                : "N/A"}
            </span>
          </div>
        </div>
        {!existingOffer && target === "direct" && (
          <div className="flex max-h-[40vh] flex-col gap-1 overflow-y-auto" role="listbox" aria-label="Pick a person">
            {crewError && <p className="text-sm text-destructive">{crewError}</p>}
            {!crew && !crewError && <p className="text-sm text-muted-foreground">Loading crew…</p>}
            {crew && crew.length === 0 && <p className="text-sm text-muted-foreground">No one else on this store's schedule.</p>}
            {crew?.map((c) => {
              const flags = assignFlags(c);
              const on = pickedId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  data-plain=""
                  onClick={() => setPickedId(c.id)}
                  className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted/60 ${on ? "bg-muted ring-2 ring-primary" : ""} ${c.blocked ? "opacity-70" : ""}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold">{c.name}</div>
                    <div className="truncate text-[12px] text-muted-foreground">{c.line}</div>
                  </div>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1">
                    {flags.map((f) => (
                      <span key={f} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "hsl(38 95% 90%)", color: "hsl(32 90% 22%)" }}>{f}</span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        </AppDialogBody>
        <AppDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {existingOffer ? "Close" : "Cancel"}
          </Button>
          {existingOffer ? (
            <Button variant="destructive" onClick={() => setConfirmCancel(true)} disabled={isSubmitting}>
              Cancel Offer
            </Button>
          ) : (
            <Button onClick={handleOfferUp} disabled={isSubmitting || (target === "direct" && !pickedId)}>
              {isSubmitting
                ? "Offering..."
                : target === "direct"
                  ? picked ? `Offer to ${picked.name.split(" ")[0]}` : "Offer to one person"
                  : "Offer to pool"}
            </Button>
          )}
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
      {existingOffer && (
        <CancelShiftOfferDialog
          open={confirmCancel}
          isMine={!currentUserId || existingOffer.offered_by_user_id === currentUserId}
          ownerName={shift?.profiles?.full_name || shift?.profile?.full_name || "the owner"}
          shiftLabel={shift?.shift_date ? `${DateTime.fromFormat(shift.shift_date, "yyyy-MM-dd").toFormat("ccc, LLL d")} · ${formatTime(shift.start_time)}–${formatTime(shift.end_time)}` : ""}
          claimCount={claimCount}
          busy={isSubmitting}
          onKeep={() => setConfirmCancel(false)}
          onConfirm={handleCancelOffer}
        />
      )}
    </>
  );
}
