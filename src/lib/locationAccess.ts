export interface ScopeLocation { id: string }
export interface LocationAssignment { location_id: string; show_on_schedule: boolean }

export function allInScopeChecked(checkedIds: readonly string[], scopeLocations: readonly ScopeLocation[]): boolean {
  return scopeLocations.length > 0 && scopeLocations.every(location => checkedIds.includes(location.id));
}

export function checkAllInScope(checkedIds: readonly string[], scopeLocations: readonly ScopeLocation[]): string[] {
  return [...new Set([...checkedIds, ...scopeLocations.map(location => location.id)])];
}

export function diffAssignments(before: readonly LocationAssignment[], after: readonly LocationAssignment[]) {
  const previous = new Map(before.map(row => [row.location_id, row]));
  const next = new Map(after.map(row => [row.location_id, row]));
  return {
    inserts: after.filter(row => !previous.has(row.location_id)),
    deletes: before.filter(row => !next.has(row.location_id)),
    updates: after.filter(row => previous.has(row.location_id) && previous.get(row.location_id)!.show_on_schedule !== row.show_on_schedule),
  };
}

export function mirrorFlagUpdate(canManage: boolean, loaded: boolean, next: boolean) {
  return canManage && loaded !== next ? { all_locations_enabled: next } : {};
}

export interface GroupableLocation {
  id: string;
  name: string;
  organization_id?: string | null;
  org_name?: string | null;
  brand_id?: string | null;
  brand_name?: string | null;
}
export interface LocationOrgGroup<T extends GroupableLocation> { orgId: string; orgName: string; locations: T[] }
export interface LocationBrandGroup<T extends GroupableLocation> { brandKey: string; brandName: string; orgs: LocationOrgGroup<T>[] }

const OTHER = 'Other';
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const otherLast = (a: string | null, b: string | null) => (a === null ? 1 : 0) - (b === null ? 1 : 0) || byName(a ?? OTHER, b ?? OTHER);
export const locationBrandKey = (l: GroupableLocation) => l.brand_id ?? l.brand_name ?? '__other';
export const locationOrgKey = (l: GroupableLocation) => l.organization_id ?? l.org_name ?? '__none';

/** Brand → company → store, A-Z at every level, "Other" last. A brand/company name match keeps all its stores. */
export function groupLocationsByBrandOrg<T extends GroupableLocation>(locations: readonly T[], query = ''): LocationBrandGroup<T>[] {
  const q = query.trim().toLowerCase();
  const hit = (text: string | null | undefined) => !!text && text.toLowerCase().includes(q);
  const brands = new Map<string, { name: string | null; orgs: Map<string, { name: string | null; locations: T[] }> }>();
  for (const location of locations) {
    const bk = locationBrandKey(location);
    if (!brands.has(bk)) brands.set(bk, { name: location.brand_name ?? null, orgs: new Map() });
    const brand = brands.get(bk)!;
    const ok = locationOrgKey(location);
    if (!brand.orgs.has(ok)) brand.orgs.set(ok, { name: location.org_name ?? null, locations: [] });
    brand.orgs.get(ok)!.locations.push(location);
  }
  const out: LocationBrandGroup<T>[] = [];
  for (const [brandKey, brand] of [...brands].sort((a, b) => otherLast(a[1].name, b[1].name))) {
    const brandHit = !q || hit(brand.name);
    const orgs: LocationOrgGroup<T>[] = [];
    for (const [orgId, org] of [...brand.orgs].sort((a, b) => otherLast(a[1].name, b[1].name))) {
      const keepAll = brandHit || hit(org.name);
      const stores = [...org.locations].sort((a, b) => byName(a.name, b.name)).filter(l => keepAll || hit(l.name));
      if (stores.length) orgs.push({ orgId, orgName: org.name ?? OTHER, locations: stores });
    }
    if (orgs.length) out.push({ brandKey, brandName: brand.name ?? OTHER, orgs });
  }
  return out;
}

export function spansMultipleGroups(locations: readonly GroupableLocation[]): boolean {
  return new Set(locations.map(locationBrandKey)).size > 1 || new Set(locations.map(locationOrgKey)).size > 1;
}

export interface CrossScopeWarning {
  kind: 'brand' | 'org';
  employeeName: string;
  currentStore: string;        // first current store A-Z, plus " and N more"
  currentBrand: string;
  currentOrg: string;
  newStore: string;
  newBrand: string;
  newOrg: string;
  orgAlsoDiffers: boolean;
  otherAddedCount: number;     // other added stores besides newStore
}

/** Warn when newly added stores fall outside the employee's current brands or companies. Never changes data. */
export function crossScopeWarning({ employeeName, currentIds, addedIds, locationsById }: {
  employeeName: string;
  currentIds: readonly string[];
  addedIds: readonly string[];
  locationsById: ReadonlyMap<string, GroupableLocation>;
}): CrossScopeWarning | null {
  const current = currentIds.map(id => locationsById.get(id)).filter(Boolean).sort((a, b) => byName(a!.name, b!.name)) as GroupableLocation[];
  const added = addedIds.map(id => locationsById.get(id)).filter(Boolean).sort((a, b) => byName(a!.name, b!.name)) as GroupableLocation[];
  if (!current.length || !added.length) return null;
  const brands = new Set(current.map(locationBrandKey));
  const orgs = new Set(current.map(locationOrgKey));
  const first = current[0];
  const base = {
    employeeName,
    currentStore: current.length > 1 ? `${first.name} and ${current.length - 1} more` : first.name,
    currentBrand: first.brand_name ?? OTHER,
    currentOrg: first.org_name ?? OTHER,
    otherAddedCount: added.length - 1,
  };
  const brandMiss = added.find(l => !brands.has(locationBrandKey(l)));
  if (brandMiss) return { ...base, kind: 'brand', newStore: brandMiss.name, newBrand: brandMiss.brand_name ?? OTHER, newOrg: brandMiss.org_name ?? OTHER, orgAlsoDiffers: !orgs.has(locationOrgKey(brandMiss)) };
  const orgMiss = added.find(l => !orgs.has(locationOrgKey(l)));
  if (orgMiss) return { ...base, kind: 'org', newStore: orgMiss.name, newBrand: orgMiss.brand_name ?? OTHER, newOrg: orgMiss.org_name ?? OTHER, orgAlsoDiffers: true };
  return null;
}

export function crossScopeWarningText(w: CrossScopeWarning): { title: string; body: string } {
  if (w.kind === 'brand') return {
    title: 'Different brand',
    body: `${w.employeeName} is at ${w.currentStore} (${w.currentBrand}). ${w.newStore} is a ${w.newBrand} store.${w.orgAlsoDiffers ? ` It also belongs to a different company, ${w.newOrg}.` : ''}`,
  };
  return { title: 'Different company', body: `${w.employeeName} works for ${w.currentOrg}. ${w.newStore} belongs to ${w.newOrg}.` };
}
