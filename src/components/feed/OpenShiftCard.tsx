import { DateTime } from "luxon";
import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { uniqueChannelName } from "@/lib/realtimeChannelName";
import { toast } from "sonner";
import { useUserRole } from "@/hooks/useUserRole";
import { getDisplayName } from "@/utils/displayName";
import { ShiftOfferConfirmDialog, AssignShiftDialog, CancelShiftOfferDialog, type ConfirmTarget } from "@/components/schedule/ShiftMarketplaceDialogs";
import { approveShiftOffer, assignShiftOffer, undoShiftOffer, cancelShiftOffer, OPEN_SHIFT_OFFERS_KEY, UNDO_MS } from "@/lib/shiftMarketplace";
import {
  canSeeShiftOffer, declineDirectShiftOffer, directOfferActions, directOfferPill, directViewerRole, isDirectOffer,
  loadPassedUserIds, managerDeclineDirectShiftOffer, redirectDirectShiftOffer, sendDirectShiftOfferToPool,
} from "@/lib/directShiftOffer";

interface OpenShiftCardProps {
  offerId: string;
  /** Shift already began: still listed until it ends, but claim/assign are closed. */
  started?: boolean;
  /** Store name, shown when the viewer has more than one store. */
  storeTag?: string | null;
  /** Kept for callers; the card is always the slim feed row now. */
  compact?: boolean;
  /** 'pill' = the short rounded card in the sideways row above the feed. */
  variant?: 'row' | 'pill';
}

interface ShiftClaim {
  id: string;
  user_id: string;
  created_at: string;
  profile: {
    id: string;
    full_name: string;
    nickname: string | null;
    profile_photo_url: string | null;
  };
}

/** Open shift slim row in the feed's Open Shifts card: Claim (everyone except the poster), Assign (manager+),
 *  Cancel (poster or manager+, with a confirm dialog), Undo via toast. */
export function OpenShiftCard({ offerId, started = false, variant = 'row', storeTag }: OpenShiftCardProps) {
  const [offer, setOffer] = useState<any>(null);
  const [claims, setClaims] = useState<ShiftClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserName, setCurrentUserName] = useState<string>("You");
  const { role, isManager } = useUserRole();
  // Manager+ (manager, general manager, admins): assign; their own claim is instant. Shift managers are not manager+.
  const isManagerPlus = isManager || (role as string | null) === "general_manager";
  const [confirm, setConfirm] = useState<ConfirmTarget | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [redirectOpen, setRedirectOpen] = useState(false);
  const [passedIds, setPassedIds] = useState<string[]>([]);
  const [userLoaded, setUserLoaded] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const getCurrentUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setCurrentUserId(user.id);
        const { data: p } = await supabase.from("profiles").select("full_name, nickname").eq("id", user.id).maybeSingle();
        if (p) setCurrentUserName(getDisplayName(p.full_name, p.nickname));
      }
    };
    getCurrentUser().finally(() => setUserLoaded(true));
  }, []);

  useEffect(() => {
    fetchOffer();
    fetchClaims();

    const offerChannel = supabase
      .channel(uniqueChannelName(`shift-offer-${offerId}`))
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "shift_offers",
          filter: `id=eq.${offerId}`
        },
        () => fetchOffer()
      )
      .subscribe();

    const claimsChannel = supabase
      .channel(uniqueChannelName(`shift-claims-${offerId}`))
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shift_offer_claims",
          filter: `shift_offer_id=eq.${offerId}`
        },
        () => fetchClaims()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(offerChannel);
      supabase.removeChannel(claimsChannel);
    };
  }, [offerId]);

  const fetchOffer = async () => {
    try {
      // "*" so the direct-offer columns (migration 0174) come along once they exist, and nothing breaks before.
      const { data, error } = await supabase
        .from("shift_offers")
        .select(`
          *,
          shift:scheduled_shifts (
            id,
            shift_date,
            start_time,
            end_time,
            template:shift_templates (
              position,
              color
            )
          ),
          offered_by:profiles!shift_offers_offered_by_user_id_fkey (
            id,
            full_name,
            nickname,
            profile_photo_url
          ),
          claimed_by:profiles!shift_offers_claimed_by_user_id_fkey (
            id,
            full_name,
            nickname
          )
        `)
        .eq("id", offerId)
        .single();

      if (error) throw error;
      // Recipient name for direct offers, looked up separately (no FK embed, so nothing depends on the new FK name).
      let offered_to: any = null;
      const toId = (data as any)?.offered_to_user_id;
      if ((data as any)?.offer_target === 'direct' && toId) {
        const { data: rp } = await supabase.from("profiles").select("id, full_name, nickname").eq("id", toId).maybeSingle();
        offered_to = rp ?? { id: toId, full_name: '', nickname: null };
      }
      setOffer(data ? { ...(data as any), offered_to } : data);
    } catch (error) {
      console.error("Error fetching shift offer:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchClaims = async () => {
    try {
      const { data, error } = await supabase
        .from("shift_offer_claims")
        .select(`
          id,
          user_id,
          created_at,
          profile:profiles (
            id,
            full_name,
            nickname,
            profile_photo_url
          )
        `)
        .eq("shift_offer_id", offerId)
        .order("created_at", { ascending: true });

      if (error) throw error;
      setClaims(data || []);
    } catch (error) {
      console.error("Error fetching claims:", error);
    }
  };

  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(":");
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${minutes}${ampm}`;
  };

  // Tap Claim: always a confirm sheet first (the day as it will be). A manager's own Claim is a take-over (instant).
  const handleClaim = () => {
    if (!currentUserId || !offer) return;
    if (currentUserId === offer.offered_by.id && !isManagerPlus) {
      toast.error("You cannot claim your own shift");
      return;
    }
    if (claims.some((c) => c.user_id === currentUserId) && !isManagerPlus) {
      toast.error("You've already claimed this shift");
      return;
    }
    setConfirm({ verb: "Claim", person: { id: currentUserId, name: currentUserName }, takeOver: isManagerPlus });
  };

  // Team member claim: a pending claim the managers approve.
  const savePendingClaim = async (userId: string) => {
    const { error: claimError } = await supabase
      .from("shift_offer_claims")
      .insert({ shift_offer_id: offerId, user_id: userId });
    if (claimError) throw claimError;
    if (claims.length === 0) {
      const { error } = await supabase
        .from("shift_offers")
        .update({ claimed_by_user_id: userId, status: "claimed" })
        .eq("id", offerId);
      if (error) throw error;
    }
  };

  const offerUndo = (who: string) => {
    toast.success(`Shift given to ${who}`, {
      duration: UNDO_MS,
      action: { label: "Undo", onClick: () => { void handleUndo(); } },
    });
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setProcessing(true);
    try {
      if (confirm.verb === "Approve") {
        await approveShiftOffer(offerId, confirm.person.id);
        offerUndo(confirm.person.name.split(" ")[0]);
      } else if (confirm.verb === "Assign" || (confirm.verb === "Claim" && isManagerPlus)) {
        await assignShiftOffer(offerId, confirm.person.id);
        offerUndo(confirm.verb === "Claim" ? "you" : confirm.person.name.split(" ")[0]);
      } else {
        await savePendingClaim(confirm.person.id);
        toast.success("Shift claimed! Awaiting approval.");
      }
      setConfirm(null);
    } catch (error: any) {
      console.error("Shift marketplace action failed:", error);
      toast.error(error?.message || "Not saved");
    } finally {
      setProcessing(false);
    }
  };

  const handleUndo = async () => {
    setProcessing(true);
    try {
      await undoShiftOffer(offerId);
      toast.success("Undone. The shift is back with its owner.");
    } catch (error: any) {
      toast.error(error?.message || "Undo failed");
    } finally {
      setProcessing(false);
    }
  };

  // Poster or manager+ confirmed "Cancel offer": one RPC sets status = 'cancelled'; the shift stays with its owner.
  const handleCancelOffer = async () => {
    setProcessing(true);
    try {
      await cancelShiftOffer(offerId);
      setCancelOpen(false);
      toast.success("Shift offer cancelled");
      // shift_offers is not in the realtime publication, so refresh the Shift Swaps list here.
      await queryClient.invalidateQueries({ queryKey: [OPEN_SHIFT_OFFERS_KEY] });
      await fetchOffer();
    } catch (error: any) {
      toast.error(error?.message || "Could not cancel this offer");
    } finally {
      setProcessing(false);
    }
  };

  const refreshAfterDirect = async () => {
    await queryClient.invalidateQueries({ queryKey: [OPEN_SHIFT_OFFERS_KEY] });
    await fetchOffer();
  };

  const runDirect = async (fn: () => Promise<unknown>, ok: string) => {
    setProcessing(true);
    try {
      await fn();
      toast.success(ok);
      await refreshAfterDirect();
    } catch (error: any) {
      toast.error(error?.message || "Not saved");
    } finally {
      setProcessing(false);
    }
  };

  const openRedirect = async () => {
    setPassedIds(await loadPassedUserIds(offerId));
    setRedirectOpen(true);
  };

  if (loading || !userLoaded) {
    return <div className="text-sm text-muted-foreground">Loading shift...</div>;
  }

  if (offer && offer.status === 'cancelled') return null;

  if (!offer || !offer.shift) {
    return <div className="text-sm text-muted-foreground">Shift no longer available</div>;
  }

  const d = DateTime.fromFormat(offer.shift.shift_date, 'yyyy-MM-dd');
  const status =
    offer.status === 'approved' ? { t: `Covered${offer.claimed_by ? ` by ${getDisplayName(offer.claimed_by.full_name, offer.claimed_by.nickname)}` : ''}`, c: 'bg-success/15 text-success' }
    : offer.status === 'claimed' ? { t: `${claims.length || 1} wants it · needs approval`, c: 'bg-accent/15 text-accent' }
    : null;
  const isMine = currentUserId === offer.offered_by?.id;
  const open = offer.status === 'available' || offer.status === 'claimed';
  const alreadyClaimed = claims.some((c) => c.user_id === currentUserId);
  // Never Claim on your own shift, managers included (assign_shift_offer rejects giving a shift back to its owner).
  const canClaim = open && !started && !isMine && (isManagerPlus || !alreadyClaimed);
  const canAssign = open && !started && isManagerPlus;
  // Poster can withdraw their own offer; manager+ can also pull someone else's open offer.
  const canCancel = open && !started && (isMine || isManagerPlus);

  // ---- Direct offer (one person) ----
  const direct = isDirectOffer(offer);
  if (direct && !canSeeShiftOffer(offer, currentUserId, isManagerPlus, offer.offered_by?.id)) return null;
  const dViewer = direct ? directViewerRole(offer, currentUserId, isManagerPlus, offer.offered_by?.id) : 'none';
  const recipientName = offer.offered_to ? getDisplayName(offer.offered_to.full_name, offer.offered_to.nickname) : null;
  const dPill = direct && !started ? directOfferPill(offer, dViewer, recipientName) : null;
  const dAct = directOfferActions(offer, dViewer, started, direct && !!currentUserId && offer.offered_to_user_id === currentUserId);
  const pillCls = (tone: string) => tone === 'accent' ? 'bg-accent/15 text-accent' : tone === 'warn' ? 'bg-amber-500/15 text-amber-700' : 'bg-muted text-muted-foreground';

  const dialogs = (
    <>
      <ShiftOfferConfirmDialog
        shiftId={offer.shift.id}
        ownerName={getDisplayName(offer.offered_by.full_name, offer.offered_by.nickname)}
        target={confirm}
        busy={processing}
        onCancel={() => setConfirm(null)}
        onConfirm={handleConfirm}
      />
      {(direct ? dAct.cancel : canCancel) && (
        <CancelShiftOfferDialog
          open={cancelOpen}
          isMine={isMine}
          ownerName={getDisplayName(offer.offered_by.full_name, offer.offered_by.nickname)}
          shiftLabel={`${d.toFormat('ccc, LLL d')} · ${formatTime(offer.shift.start_time)}–${formatTime(offer.shift.end_time)}`}
          claimCount={claims.length}
          busy={processing}
          onKeep={() => setCancelOpen(false)}
          onConfirm={handleCancelOffer}
        />
      )}
      {direct && (dAct.pickSomeoneElse) && (
        <AssignShiftDialog
          open={redirectOpen}
          shiftId={offer.shift.id}
          claimerIds={[]}
          title="Pick someone else"
          excludeIds={[offer.offered_by?.id, offer.offered_to_user_id].filter(Boolean)}
          passedIds={passedIds}
          onClose={() => setRedirectOpen(false)}
          onPick={(p) => {
            setRedirectOpen(false);
            // Same offer row gets the new recipient; no new offer is created.
            void runDirect(() => redirectDirectShiftOffer(offerId, p.id), `Offered to ${p.name.split(" ")[0]}`);
          }}
        />
      )}
      {isManagerPlus && (
        <AssignShiftDialog
          open={assignOpen}
          shiftId={offer.shift.id}
          claimerIds={claims.map((c) => c.user_id)}
          onClose={() => setAssignOpen(false)}
          onPick={(p, info) => {
            setAssignOpen(false);
            // Picking someone who claimed approves their claim; anyone else is a direct assign.
            setConfirm({ verb: info.claimed ? "Approve" : "Assign", person: p, flags: info.flags });
          }}
        />
      )}
    </>
  );

  if (variant === 'pill') {
    // Same actions and rules as the row, as one split button: first is the button, the rest sit under the arrow.
    const actions: { label: string; run: () => void }[] = [];
    if (direct ? dAct.claim : canClaim) actions.push({ label: 'Claim', run: handleClaim });
    if (direct ? dAct.assign : canAssign) actions.push({ label: 'Assign', run: () => setAssignOpen(true) });
    if (direct && dAct.deny) actions.push({ label: 'Deny', run: () => void runDirect(() => declineDirectShiftOffer(offerId), 'You passed on this shift') });
    if (direct && dAct.pickSomeoneElse) actions.push({ label: dViewer === 'manager' && offer.direct_state === 'pending' ? 'Assign to someone else' : 'Pick someone else', run: () => void openRedirect() });
    if (direct && dAct.sendToPool) actions.push({ label: 'Send to pool', run: () => void runDirect(() => sendDirectShiftOfferToPool(offerId), 'Sent to the pool') });
    if (direct && dAct.denyForThem) actions.push({ label: 'Deny for them', run: () => void runDirect(() => managerDeclineDirectShiftOffer(offerId), 'Declined by manager') });
    if (direct ? dAct.cancel : canCancel) actions.push({ label: 'Cancel offer', run: () => setCancelOpen(true) });
    const [first, ...rest] = actions;
    const who = getDisplayName(offer.offered_by.full_name, offer.offered_by.nickname);
    const note = status?.t ?? dPill?.text ?? (started ? 'Shift started' : null);

    return (
      <div className="flex w-[19rem] shrink-0 items-center gap-2.5 rounded-full bg-primary/10 py-2 pl-2 pr-3">
        <Avatar className="h-11 w-11 shrink-0 ring-2 ring-primary">
          <AvatarImage src={offer.offered_by.profile_photo_url ?? undefined} alt={who} />
          <AvatarFallback className="bg-card text-xs font-semibold">{who.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[13px] font-semibold text-foreground">{who}</div>
          {(note || offer.shift.template?.position || storeTag) && (
            <div className="truncate text-[11px] text-muted-foreground">{[storeTag, note ?? offer.shift.template?.position].filter(Boolean).join(' · ')}</div>
          )}
          <div className="truncate text-[11px] text-foreground">{d.toFormat('ccc d')} · {formatTime(offer.shift.start_time)}–{formatTime(offer.shift.end_time)}</div>
        </div>
        {first && (
          <div className="flex shrink-0 items-stretch overflow-hidden rounded-full bg-accent text-accent-foreground">
            <button type="button" className="h-8 max-w-24 truncate px-3 text-xs font-semibold disabled:opacity-50" onClick={first.run} disabled={processing}>{first.label}</button>
            {rest.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="More shift actions" className="border-l border-accent-foreground/30 px-1.5" disabled={processing}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {rest.map((x) => <DropdownMenuItem key={x.label} onSelect={x.run}>{x.label}</DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
        {dialogs}
      </div>
    );
  }

  // Slim row: date, time, role, who posted, existing status text, then Claim (everyone) and Assign (manager+).
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2.5">
      {/* Basis keeps the date/time on one line at 375px; buttons drop to a second line instead of squeezing it. */}
      <div className="min-w-0 flex-1 basis-52">
        <div className="text-sm font-semibold text-foreground">
          {d.toFormat('ccc, LLL d')} · {formatTime(offer.shift.start_time)}–{formatTime(offer.shift.end_time)}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {offer.shift.template?.position || 'Shift'} · {getDisplayName(offer.offered_by.full_name, offer.offered_by.nickname)}
        </div>
        {status && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.c}`}>{status.t}</span>}
        {dPill && !status && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillCls(dPill.tone)}`}>{dPill.text}</span>}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5 empty:hidden">
      {open && started && (
        <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">Shift started</span>
      )}
      {!direct && canClaim && (
        <Button size="xs" className="shrink-0 rounded-full px-4" onClick={handleClaim} disabled={processing}>Claim</Button>
      )}
      {!direct && canAssign && (
        <Button size="xs" variant="outline" className="shrink-0 rounded-full px-3" onClick={() => setAssignOpen(true)} disabled={processing}>Assign</Button>
      )}
      {direct && dAct.claim && (
        <Button size="xs" className="shrink-0 rounded-full px-4" onClick={handleClaim} disabled={processing}>Claim</Button>
      )}
      {direct && dAct.deny && (
        <Button size="xs" variant="outline" className="shrink-0 rounded-full px-3" disabled={processing}
          onClick={() => runDirect(() => declineDirectShiftOffer(offerId), "You passed on this shift")}>
          Deny
        </Button>
      )}
      {direct && dAct.pickSomeoneElse && (
        <Button size="xs" variant="outline" className="shrink-0 rounded-full px-3" onClick={openRedirect} disabled={processing}>
          {dViewer === 'manager' && offer.direct_state === 'pending' ? 'Assign to someone else' : 'Pick someone else'}
        </Button>
      )}
      {direct && dAct.sendToPool && (
        <Button size="xs" variant="outline" className="shrink-0 rounded-full px-3" disabled={processing}
          onClick={() => runDirect(() => sendDirectShiftOfferToPool(offerId), "Sent to the pool")}>
          Send to pool
        </Button>
      )}
      {direct && dAct.denyForThem && (
        <Button size="xs" variant="ghost" className="shrink-0 rounded-full px-2.5 text-muted-foreground" disabled={processing}
          onClick={() => runDirect(() => managerDeclineDirectShiftOffer(offerId), "Declined by manager")}>
          Deny for them
        </Button>
      )}
      {direct && dAct.assign && (
        <Button size="xs" variant="outline" className="shrink-0 rounded-full px-3" onClick={() => setAssignOpen(true)} disabled={processing}>Assign</Button>
      )}
      {(direct ? dAct.cancel : canCancel) && (
        <Button size="xs" variant="ghost" className="shrink-0 rounded-full px-2.5 text-muted-foreground" onClick={() => setCancelOpen(true)} disabled={processing} aria-label="Cancel shift offer">Cancel</Button>
      )}
      </div>
      {dialogs}
    </div>
  );
}
