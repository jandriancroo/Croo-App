import { describe, expect, it } from 'vitest';
import { allInScopeChecked, checkAllInScope, diffAssignments, mirrorFlagUpdate } from './locationAccess';

const scope = [{ id: 'sandbox-a' }, { id: 'sandbox-b' }];
describe('explicit location assignments', () => {
  it('requires every in-scope store, never a vacuous empty scope', () => {
    expect(allInScopeChecked(['sandbox-a'], scope)).toBe(false);
    expect(allInScopeChecked(['sandbox-a', 'sandbox-b', 'other-org'], scope)).toBe(true);
    expect(allInScopeChecked([], [])).toBe(false);
  });
  it('checks only scope additions and preserves existing outside assignments', () => {
    expect(checkAllInScope(['other-org', 'sandbox-a'], scope)).toEqual(['other-org', 'sandbox-a', 'sandbox-b']);
    expect(checkAllInScope([], scope)).toEqual(['sandbox-a', 'sandbox-b']);
  });
  it('diffs additions, removals and schedule changes without touching unchanged rows', () => {
    const before = [{ location_id: 'keep', show_on_schedule: true }, { location_id: 'change', show_on_schedule: true }, { location_id: 'remove', show_on_schedule: false }];
    const after = [{ location_id: 'keep', show_on_schedule: true }, { location_id: 'change', show_on_schedule: false }, { location_id: 'add', show_on_schedule: true }];
    expect(diffAssignments(before, after)).toEqual({ inserts: [after[2]], deletes: [before[2]], updates: [after[1]] });
    expect(diffAssignments(before, before)).toEqual({ inserts: [], deletes: [], updates: [] });
  });
  it('omits unchanged flags and every non-admin flag', () => {
    expect(mirrorFlagUpdate(true, true, true)).toEqual({});
    expect(mirrorFlagUpdate(true, false, false)).toEqual({});
    expect(mirrorFlagUpdate(false, false, true)).toEqual({});
    expect(mirrorFlagUpdate(false, true, false)).toEqual({});
    expect(mirrorFlagUpdate(true, true, false)).toEqual({ all_locations_enabled: false });
    expect(mirrorFlagUpdate(true, false, true)).toEqual({ all_locations_enabled: true });
  });
});
import { crossScopeWarning, crossScopeWarningText, groupLocationsByBrandOrg, spansMultipleGroups } from './locationAccess';

const L = (id: string, name: string, org: string | null, brand: string | null) =>
  ({ id, name, organization_id: org ? `org-${org}` : null, org_name: org, brand_id: brand ? `brand-${brand}` : null, brand_name: brand });
const fixture = [
  L('z', 'Zeta Store', 'Sierra Foods', 'Wings'), L('c', 'Carson', 'Nevada Foods', 'Pizza'),
  L('a', 'Alpha', 'Nevada Foods', 'Pizza'), L('m', 'Mystery', null, null), L('r', 'Reno', 'Acme Co', 'Pizza'),
];
const byId = new Map(fixture.map(l => [l.id, l]));

describe('groupLocationsByBrandOrg', () => {
  it('sorts A-Z at every level with Other last', () => {
    const groups = groupLocationsByBrandOrg(fixture);
    expect(groups.map(g => g.brandName)).toEqual(['Pizza', 'Wings', 'Other']);
    expect(groups[0].orgs.map(o => o.orgName)).toEqual(['Acme Co', 'Nevada Foods']);
    expect(groups[0].orgs[1].locations.map(l => l.name)).toEqual(['Alpha', 'Carson']);
  });
  it('search keeps the parents of matching stores and drops empty groups', () => {
    const groups = groupLocationsByBrandOrg(fixture, 'carS');
    expect(groups).toHaveLength(1);
    expect(groups[0].brandName).toBe('Pizza');
    expect(groups[0].orgs.map(o => o.orgName)).toEqual(['Nevada Foods']);
    expect(groups[0].orgs[0].locations.map(l => l.id)).toEqual(['c']);
  });
  it('a brand or company name match keeps all its stores', () => {
    expect(groupLocationsByBrandOrg(fixture, 'wings')[0].orgs[0].locations.map(l => l.id)).toEqual(['z']);
    expect(groupLocationsByBrandOrg(fixture, 'pizza')[0].orgs.flatMap(o => o.locations).map(l => l.id)).toEqual(['r', 'a', 'c']);
    expect(groupLocationsByBrandOrg(fixture, 'nevada')[0].orgs[0].locations.map(l => l.id)).toEqual(['a', 'c']);
  });
});

describe('spansMultipleGroups', () => {
  it('is false for one company, true across companies or brands', () => {
    expect(spansMultipleGroups([byId.get('a')!, byId.get('c')!])).toBe(false);
    expect(spansMultipleGroups([byId.get('a')!, byId.get('r')!])).toBe(true);
    expect(spansMultipleGroups([byId.get('a')!, byId.get('z')!])).toBe(true);
  });
});

describe('crossScopeWarning', () => {
  const run = (currentIds: string[], addedIds: string[]) => crossScopeWarning({ employeeName: 'Dana', currentIds, addedIds, locationsById: byId });
  it('same brand and company: no warning', () => expect(run(['a'], ['c'])).toBeNull());
  it('same brand, different company: org warning', () => {
    const w = run(['a', 'c'], ['r'])!;
    expect(w.kind).toBe('org');
    expect(crossScopeWarningText(w)).toEqual({ title: 'Different company', body: 'Dana works for Nevada Foods. Reno belongs to Acme Co.' });
  });
  it('different brand: brand warning that mentions the company', () => {
    const w = run(['a', 'c'], ['z', 'r'])!;
    expect(w.kind).toBe('brand');
    expect(w.otherAddedCount).toBe(1);
    expect(crossScopeWarningText(w)).toEqual({ title: 'Different brand',
      body: 'Dana is at Alpha and 1 more (Pizza). Zeta Store is a Wings store. It also belongs to a different company, Sierra Foods.' });
  });
  it('no known current stores or nothing added: no warning', () => {
    expect(run([], ['z'])).toBeNull();
    expect(run(['unknown'], ['z'])).toBeNull();
    expect(run(['a'], [])).toBeNull();
  });
  it('employee already in two brands: no warning for either', () => {
    expect(run(['a', 'z'], ['c'])).toBeNull();
    expect(run(['c', 'z'], ['a'])).toBeNull();
  });
});
