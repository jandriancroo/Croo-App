// Direct shift offer (Pool or one person). Pure rules + the RPC wrappers.
// Scope: SHARED_WORKSPACE/schedule/direct-shift-offer-scope.md
// Locked (Jordan, Dec 17 2026):
//   1. A direct offer is hidden from everyone except the person offered, the offerer, and managers.
//   2. On deny, the ping goes to the offerer only (not managers); managers still see the card in Chat as passed/denied.
// Migration: supabase/migrations/0174_direct_shift_offer.sql (not applied until Jordan names the ship).
import { supabase } from '@/integrations/supabase/client';

export type OfferTarget = 'pool' | 'direct';
export type DirectState = 'pending' | 'declined' | 'claimed';

export interface DirectOfferFields {
  status: string;
  offer_target?: string | null;
  offered_to_user_id?: string | null;
  direct_state?: string | null;
  direct_action_role?: string | null;
  offered_by_user_id?: string | null;
}

/** Before migration 0174 the column is absent: every offer is a pool offer. */
export const isDirectOffer = (o: { offer_target?: string | null } | null | undefined) => o?.offer_target === 'direct';

/** Locked rule 1. Pool offers: everyone (store scoping is done by the caller / RLS). */
export function canSeeShiftOffer(
  o: DirectOfferFields,
  viewerId: string | null | undefined,
  viewerIsManagerPlus: boolean,
  offeredById?: string | null,
): boolean {
  if (!isDirectOffer(o)) return true;
  if (viewerIsManagerPlus) return true;
  if (!viewerId) return false;
  const offerer = offeredById ?? o.offered_by_user_id ?? null;
  return o.offered_to_user_id === viewerId || offerer === viewerId;
}

export type DirectViewerRole = 'recipient' | 'offerer' | 'manager' | 'none';

/** Who is looking at a direct offer. Manager wins over offerer so a manager who offered still gets manager tools. */
export function directViewerRole(
  o: DirectOfferFields,
  viewerId: string | null | undefined,
  viewerIsManagerPlus: boolean,
  offeredById: string | null | undefined,
): DirectViewerRole {
  if (!isDirectOffer(o) || !viewerId) return 'none';
  if (viewerIsManagerPlus) return 'manager';
  if (offeredById && offeredById === viewerId) return 'offerer';
  if (o.offered_to_user_id === viewerId) return 'recipient';
  return 'none';
}

const first = (name: string | null | undefined) => (name || 'They').split(' ')[0];

export interface DirectPill { text: string; tone: 'accent' | 'muted' | 'warn' }

/** Status pill for a direct offer row, per viewer. Null = no extra pill. */
export function directOfferPill(
  o: DirectOfferFields,
  viewer: DirectViewerRole,
  recipientName: string | null | undefined,
): DirectPill | null {
  if (!isDirectOffer(o)) return null;
  const name = first(recipientName);
  const byManager = o.direct_action_role === 'manager';
  if (o.status === 'claimed') return { text: `${name} wants it · needs approval`, tone: 'accent' };
  if (o.direct_state === 'declined') {
    if (byManager) return { text: 'Declined by manager', tone: 'warn' };
    return { text: viewer === 'recipient' ? 'You passed' : `${name} passed`, tone: 'warn' };
  }
  if (o.direct_state === 'pending') {
    if (viewer === 'recipient') return { text: 'Offered to you', tone: 'accent' };
    if (byManager && viewer === 'offerer') return { text: `Reassigned by manager to ${name}`, tone: 'muted' };
    return { text: `Offered to ${name}`, tone: 'muted' };
  }
  return null;
}

export interface DirectActions {
  claim: boolean;
  deny: boolean;
  pickSomeoneElse: boolean;
  sendToPool: boolean;
  denyForThem: boolean;
  assign: boolean;
  cancel: boolean;
}

/** Buttons on a direct offer row. Pool rows never use this (they keep today's buttons, no Deny). */
export function directOfferActions(
  o: DirectOfferFields,
  viewer: DirectViewerRole,
  started: boolean,
  viewerIsRecipient = false,
): DirectActions {
  const none: DirectActions = { claim: false, deny: false, pickSomeoneElse: false, sendToPool: false, denyForThem: false, assign: false, cancel: false };
  if (!isDirectOffer(o) || started) return none;
  const open = o.status === 'available';
  const pending = open && o.direct_state === 'pending';
  const declined = open && o.direct_state === 'declined';
  const stillOpen = o.status === 'available' || o.status === 'claimed';
  if (viewer === 'recipient') {
    return { ...none, claim: pending, deny: pending };
  }
  if (viewer === 'offerer') {
    return { ...none, pickSomeoneElse: declined, sendToPool: declined, cancel: stillOpen };
  }
  if (viewer === 'manager') {
    return {
      ...none,
      // A manager who is also the recipient can still claim/deny for themselves.
      claim: pending && viewerIsRecipient,
      deny: pending && viewerIsRecipient,
      pickSomeoneElse: open && (pending || declined),
      sendToPool: open && (pending || declined),
      denyForThem: pending,
      assign: stillOpen,
      cancel: stillOpen,
    };
  }
  return none;
}

/** Redirect picker: hide the shift owner and the current recipient. People who passed earlier stay, marked. */
export function redirectCandidates<T extends { id: string }>(
  list: T[],
  opts: { ownerId: string | null | undefined; currentRecipientId: string | null | undefined; passedIds: string[] },
): (T & { passedEarlier: boolean })[] {
  return list
    .filter((c) => c.id !== opts.ownerId && c.id !== opts.currentRecipientId)
    .map((c) => ({ ...c, passedEarlier: opts.passedIds.includes(c.id) }));
}

/** "One person" picker in Offer Up: hide the shift owner only. */
export function offerTargetCandidates<T extends { id: string }>(list: T[], ownerId: string | null | undefined): T[] {
  return list.filter((c) => c.id !== ownerId);
}

const rpc = (fn: string, args: Record<string, unknown>) =>
  (supabase.rpc as any)(fn, args).then((r: { data: any; error: any }) => { if (r.error) throw r.error; return r.data; });

export const offerShiftDirect = (shiftId: string, toUserId: string): Promise<string> =>
  rpc('offer_shift_direct', { _shift_id: shiftId, _to_user_id: toUserId });
export const declineDirectShiftOffer = (offerId: string) => rpc('decline_direct_shift_offer', { _offer_id: offerId });
export const managerDeclineDirectShiftOffer = (offerId: string) => rpc('manager_decline_direct_shift_offer', { _offer_id: offerId });
export const redirectDirectShiftOffer = (offerId: string, toUserId: string) =>
  rpc('redirect_direct_shift_offer', { _offer_id: offerId, _to_user_id: toUserId });
export const sendDirectShiftOfferToPool = (offerId: string) => rpc('send_direct_shift_offer_to_pool', { _offer_id: offerId });

/** People who declined this offer earlier (for the "Passed earlier" mark). Empty if the history table is not there yet. */
export async function loadPassedUserIds(offerId: string): Promise<string[]> {
  const { data, error } = await (supabase.from as any)('shift_offer_direct_history')
    .select('to_user_id, action').eq('offer_id', offerId).eq('action', 'declined');
  if (error || !data) return [];
  return [...new Set((data as any[]).map((r) => r.to_user_id).filter(Boolean))] as string[];
}
