import { describe, expect, it } from 'vitest';
import {
  canSeeShiftOffer, directOfferActions, directOfferPill, directViewerRole, isDirectOffer,
  offerTargetCandidates, redirectCandidates,
} from './directShiftOffer';

const owner = 'owner', maya = 'maya', leo = 'leo', mgr = 'mgr';
const direct = (state = 'pending', to = maya, role: string | null = null, status = 'available') => ({
  status, offer_target: 'direct', offered_to_user_id: to, direct_state: state, direct_action_role: role, offered_by_user_id: owner,
});
const pool = { status: 'available', offer_target: 'pool', offered_by_user_id: owner };

describe('direct shift offer: pool vs one person', () => {
  it('missing offer_target (before migration / old rows) is a pool offer', () => {
    expect(isDirectOffer({} as { offer_target?: string | null })).toBe(false);
    expect(isDirectOffer(pool)).toBe(false);
    expect(isDirectOffer(direct())).toBe(true);
  });
  it('one-person picker hides the shift owner', () => {
    expect(offerTargetCandidates([{ id: owner }, { id: maya }, { id: leo }], owner).map((c) => c.id)).toEqual([maya, leo]);
  });
});

describe('direct shift offer: visibility (locked rule 1)', () => {
  it('recipient, offerer and managers see a direct offer; other staff do not', () => {
    const o = direct();
    expect(canSeeShiftOffer(o, maya, false, owner)).toBe(true);
    expect(canSeeShiftOffer(o, owner, false, owner)).toBe(true);
    expect(canSeeShiftOffer(o, mgr, true, owner)).toBe(true);
    expect(canSeeShiftOffer(o, leo, false, owner)).toBe(false);
    expect(canSeeShiftOffer(o, null, false, owner)).toBe(false);
  });
  it('a passed direct offer stays visible to managers (passed state in Chat)', () => {
    expect(canSeeShiftOffer(direct('declined'), mgr, true, owner)).toBe(true);
    expect(canSeeShiftOffer(direct('declined'), leo, false, owner)).toBe(false);
  });
  it('pool offers stay visible to everyone', () => {
    expect(canSeeShiftOffer(pool, leo, false, owner)).toBe(true);
  });
  it('viewer roles', () => {
    expect(directViewerRole(direct(), maya, false, owner)).toBe('recipient');
    expect(directViewerRole(direct(), owner, false, owner)).toBe('offerer');
    expect(directViewerRole(direct(), mgr, true, owner)).toBe('manager');
    expect(directViewerRole(direct(), leo, false, owner)).toBe('none');
  });
});

describe('direct shift offer: deny', () => {
  it('recipient gets Claim + Deny only while pending', () => {
    expect(directOfferActions(direct(), 'recipient', false)).toMatchObject({ claim: true, deny: true });
    expect(directOfferActions(direct('declined'), 'recipient', false)).toMatchObject({ claim: false, deny: false });
  });
  it('after deny the offerer gets Pick someone else + Send to pool, and managers see the passed pill', () => {
    const o = direct('declined');
    expect(directOfferActions(o, 'offerer', false)).toMatchObject({ pickSomeoneElse: true, sendToPool: true });
    expect(directOfferPill(o, 'manager', 'Maya Lopez')).toEqual({ text: 'Maya passed', tone: 'warn' });
    expect(directOfferPill(o, 'recipient', 'Maya Lopez')?.text).toBe('You passed');
  });
  it('manager deny is labeled "Declined by manager"', () => {
    expect(directOfferPill(direct('declined', maya, 'manager'), 'offerer', 'Maya Lopez')?.text).toBe('Declined by manager');
  });
  it('manager redirect while pending is labeled "Reassigned by manager" for the offerer', () => {
    expect(directOfferPill(direct('pending', leo, 'manager'), 'offerer', 'Leo Park')?.text).toBe('Reassigned by manager to Leo');
  });
  it('managers can deny for the recipient only while pending; started shifts close everything', () => {
    expect(directOfferActions(direct(), 'manager', false).denyForThem).toBe(true);
    expect(directOfferActions(direct('declined'), 'manager', false).denyForThem).toBe(false);
    expect(Object.values(directOfferActions(direct(), 'recipient', true)).some(Boolean)).toBe(false);
  });
  it('a manager who is the recipient can still claim/deny for themselves', () => {
    expect(directOfferActions(direct(), 'manager', false, true)).toMatchObject({ claim: true, deny: true });
    expect(directOfferActions(direct(), 'manager', false, false)).toMatchObject({ claim: false, deny: false });
  });
  it('other staff get no actions', () => {
    expect(Object.values(directOfferActions(direct(), 'none', false)).some(Boolean)).toBe(false);
  });
});

describe('direct shift offer: redirect without duplicates', () => {
  it('redirect picker hides the owner and current recipient, marks people who passed earlier', () => {
    const list = redirectCandidates([{ id: owner }, { id: maya }, { id: leo }, { id: 'sam' }], {
      ownerId: owner, currentRecipientId: maya, passedIds: [leo],
    });
    expect(list.map((c) => [c.id, c.passedEarlier])).toEqual([[leo, true], ['sam', false]]);
  });
});
