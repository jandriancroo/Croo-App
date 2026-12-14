import { describe, expect, it } from 'vitest';
import {
  announcementScopeLocations, canPickAnnouncementLocations, capToScope, dedupePostsById, dedupeRecipientIds,
  clearAnnouncementLocations, defaultAnnouncementLocationIds, selectAllAnnouncementLocations, toggleAnnouncementLocation,
  type ScopeLocation,
} from './announcementLocations';

const A1: ScopeLocation = { id: 'a1', name: 'Hemet', organization_id: 'orgA' };
const A2: ScopeLocation = { id: 'a2', name: 'Palm Springs', organization_id: 'orgA' };
const A3: ScopeLocation = { id: 'a3', name: 'Beaumont', organization_id: 'orgA' };
const OFF: ScopeLocation = { id: 'a9', name: 'Closed store', organization_id: 'orgA', is_active: false };
const B1: ScopeLocation = { id: 'b1', name: 'Other org', organization_id: 'orgB' };
const mine = [A1, A2, A3, OFF, B1];

const orgAdmin = { isAdmin: true, isOrgAdmin: true };
const district = { isAdmin: true };
const manager = { isAdmin: false };

describe('who gets the Locations picker (scope, not title)', () => {
  it('org admin, district admin and super admin can pick; manager cannot', () => {
    expect(canPickAnnouncementLocations(orgAdmin)).toBe(true);
    expect(canPickAnnouncementLocations(district)).toBe(true);
    expect(canPickAnnouncementLocations({ isAdmin: false, isSuperAdmin: true })).toBe(true);
    expect(canPickAnnouncementLocations(manager)).toBe(false);
  });
  it('manager scope is the single current store, even when assigned to several', () => {
    expect(announcementScopeLocations(mine, A1, manager)).toEqual([A1]);
  });
  it('district admin scope = their own active stores in this org, current first', () => {
    expect(announcementScopeLocations([A1, A2, A3], A2, district).map(l => l.id)).toEqual(['a2', 'a3', 'a1']);
  });
  it('org admin scope never includes another org or a switched-off store', () => {
    expect(announcementScopeLocations(mine, A1, orgAdmin).map(l => l.id)).toEqual(['a1', 'a3', 'a2']);
  });
  it('unknown org on the current store falls back to the current store only', () => {
    expect(announcementScopeLocations(mine, { id: 'x', name: 'X' }, orgAdmin).map(l => l.id)).toEqual(['x']);
  });
  it('no current store = nothing to pick', () => {
    expect(announcementScopeLocations(mine, null, orgAdmin)).toEqual([]);
  });
});

describe('Select all and ticking are capped to the poster scope', () => {
  const scope = announcementScopeLocations(mine, A1, district);
  it('defaults to the current store', () => {
    expect(defaultAnnouncementLocationIds('a1')).toEqual(['a1']);
    expect(defaultAnnouncementLocationIds(null)).toEqual([]);
  });
  it('Select all picks exactly the scoped stores (no other org, no switched-off store)', () => {
    expect(selectAllAnnouncementLocations(scope).sort()).toEqual(['a1', 'a2', 'a3']);
  });
  it('capToScope drops out-of-scope ids and repeats', () => {
    expect(capToScope(['b1', 'a2', 'a2', 'a9', 'a1'], scope)).toEqual(['a1', 'a2']);
  });
  it('ticking an out-of-scope store does nothing', () => {
    expect(toggleAnnouncementLocation(['a1'], 'b1', scope, 'a1')).toEqual(['a1']);
    expect(toggleAnnouncementLocation(['a1'], 'a9', scope, 'a1')).toEqual(['a1']);
  });
  it('tick and untick other stores; the current (home) store always stays ticked', () => {
    const two = toggleAnnouncementLocation(['a1'], 'a2', scope, 'a1');
    expect(two.sort()).toEqual(['a1', 'a2']);
    expect(toggleAnnouncementLocation(two, 'a1', scope, 'a1').sort()).toEqual(['a1', 'a2']);
    expect(toggleAnnouncementLocation(two, 'a2', scope, 'a1')).toEqual(['a1']);
    expect(toggleAnnouncementLocation([], 'a3', scope, 'a1').sort()).toEqual(['a1', 'a3']);
  });
  it('clear leaves only the current store', () => {
    expect(clearAnnouncementLocations('a1')).toEqual(['a1']);
  });
});

describe('dedupe by announcement, not by store', () => {
  it('feed shows one card per post id', () => {
    const rows = [{ id: 'p1', location_id: 'a1' }, { id: 'p2' }, { id: 'p1', location_id: 'a2' }];
    expect(dedupePostsById(rows).map(r => r.id)).toEqual(['p1', 'p2']);
  });
  it('a person at several receiving stores gets one notification; author never notified', () => {
    expect(dedupeRecipientIds(['u1', 'u2', 'u1', 'author', null, 'u2', undefined], 'author')).toEqual(['u1', 'u2']);
  });
});
