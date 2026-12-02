// Scope is discovered on the asking user's client, never supplied by the model/body.
import { MAX_COMPARISON_STORES } from '../_shared/reports/metricRegistry.ts';

export interface ComparisonStore { id: string; name: string; organization_id?: string; org_name?: string; brand_name?: string }
export async function loadComparisonScope(db: any, admin: any, userId: string): Promise<{ stores: ComparisonStore[]; error?: string }> {
  const [profile, memberships] = await Promise.all([
    db.from('profiles').select('all_locations_enabled').eq('id', userId).maybeSingle(),
    db.from('user_locations').select('location_id, locations(id, name, is_active, organization_id, organizations(name, brand_name, brands(name)))').eq('user_id', userId),
  ]);
  if (profile.error || memberships.error) return { stores: [], error: 'Your store list could not be loaded. Try again.' };
  let rows = (memberships.data || []).map((m: any) => m.locations).filter((l: any) => l && l.is_active !== false);
  if (profile.data?.all_locations_enabled) {
    const org = memberships.data?.[0]?.locations?.organization_id;
    // No organization anchor means no expansion, never a global fallback.
    if (org) {
      const result = await db.from('locations').select('id, name, is_active, organization_id, organizations(name, brand_name, brands(name))').eq('organization_id', org).neq('is_active', false);
      if (result.error) return { stores: [], error: 'Your store list could not be loaded. Try again.' };
      rows = result.data || [];
    }
  }
  const unique = [...new Map<string, any>(rows.map((r: any) => [r.id, r])).values()];
  const checked = await Promise.all(unique.map(async (r: any) => {
    const access = await admin.rpc('has_location_access', { _user_id: userId, _location_id: r.id });
    if (access.error || access.data !== true) return null;
    return { id: r.id, name: r.name, organization_id: r.organization_id, org_name: r.organizations?.name,
      brand_name: r.organizations?.brand_name || r.organizations?.brands?.name } as ComparisonStore;
  }));
  return { stores: checked.filter((s): s is ComparisonStore => s != null) };
}
export function selectComparisonStores(stores: ComparisonStore[], args: any, currentId: string): { stores: ComparisonStore[]; error?: string } {
  const fail = (error: string) => ({ stores: [], error });
  const requestedIds = [...(Array.isArray(args?.location_ids) ? args.location_ids : []), ...(args?.location_id ? [args.location_id] : []),
    ...['other_location_id', 'compare_location_id', 'second_location_id', 'store_id'].flatMap(k => args?.[k] ? [args[k]] : []), ...(Array.isArray(args?.store_ids) ? args.store_ids : [])];
  for (const id of requestedIds) if (!stores.some(s => s.id === id)) return fail(`You don't have access to ${args?.store_name || 'that location'}.`);
  if ([args?.period_a, args?.period_b].some(p => p && (p.location_id || p.location_ids))) return fail('Choose stores at the comparison level, not inside a period.');
  const query = String(args?.scope || args?.store_name || '').trim().toLowerCase();
  let selected: ComparisonStore[];
  if (/^(all( stores| locations| brands)?|other_stores|this store vs my other stores|rank stores)$/.test(query)) selected = stores;
  else if (query) {
    const fields = (s: ComparisonStore) => [s.name, s.org_name, s.brand_name].filter((x): x is string => !!x);
    const exact = stores.filter(s => fields(s).some(n => n.toLowerCase() === query));
    selected = exact.length ? exact : stores.filter(s => fields(s).some(n => n.toLowerCase().includes(query)));
    if (!selected.length) return fail(`You don't have access to ${args?.scope || args?.store_name}.`);
    if (!exact.length && selected.length > 1) {
      const names = new Set(selected.flatMap(fields).filter(n => n.toLowerCase().includes(query)));
      if (names.size > 1) return fail(`Which did you mean: ${[...names].join(' or ')}?`);
    }
  } else if (requestedIds.length && !(requestedIds.length === 1 && requestedIds[0] === currentId)) selected = stores.filter(s => requestedIds.includes(s.id));
  else selected = stores.filter(s => s.id === currentId);
  if (!selected.length) return fail("You don't have access to that location.");
  if (selected.length > MAX_COMPARISON_STORES) return fail(`A comparison can cover at most ${MAX_COMPARISON_STORES} stores. Pick a brand or organization.`);
  return { stores: selected };
}