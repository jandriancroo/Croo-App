import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { loadComparisonScope, selectComparisonStores } from './compareScope.ts';
import { runCompareMetrics, periodValues } from './compareTool.ts';
import { reportPeriodTotals } from '../../../src/lib/reports/loaderMath.ts';

const A = 'store-a', B = 'store-b', OUTSIDE = 'store-outside';
const stores = [
  { id: A, name: 'Hemet', organization_id: 'org-a', organizations: { name: 'HH Blaze', brand_name: 'Blaze' }, is_active: true },
  { id: B, name: 'Georgetown', organization_id: 'org-a', organizations: { name: 'HH Blaze', brand_name: 'Blaze' }, is_active: true },
  { id: OUTSIDE, name: 'Other', organization_id: 'org-b', organizations: { name: 'Other org', brand_name: 'Other brand' }, is_active: true },
  { id: 'inactive', name: 'Closed', organization_id: 'org-a', is_active: false },
];
const sales = [
  { location_id: A, sale_date: '2026-11-09', net_sales: 1000, guest_count: 100, gross_sales: 1100, avg_ticket: 11 },
  { location_id: B, sale_date: '2026-11-09', net_sales: 3000, guest_count: 100, gross_sales: 3300, avg_ticket: 32 },
  { location_id: A, sale_date: '2026-11-02', net_sales: 500, guest_count: 50, gross_sales: 550, avg_ticket: 12 },
  { location_id: B, sale_date: '2026-11-02', net_sales: 1500, guest_count: 75, gross_sales: 1650, avg_ticket: 22 },
];
function clients(all = false, assigned = [A, B], denied: string[] = []) {
  const reads: { table: string; filters: Record<string, unknown> }[] = [], grants: any[] = [];
  const db = {
    from(table: string) {
      const filters: Record<string, any> = {}; reads.push({ table, filters });
      const result = () => {
        let data: any = table === 'profiles' ? { all_locations_enabled: all }
          : table === 'user_locations' ? stores.filter(s => assigned.includes(s.id)).map(s => ({ locations: s }))
          : table === 'locations' ? stores.filter(s => s.organization_id === filters.organization_id && s.is_active !== false)
          : table === 'location_settings' ? { timezone: 'America/Los_Angeles' }
          : table === 'location_hours' ? { close_time: '22:00' }
          : table === 'sales_cache' ? sales.filter(s => s.location_id === filters.location_id && s.sale_date >= filters.start && s.sale_date <= filters.end) : [];
        return { data, error: null };
      };
      const q: any = { select: () => q, eq: (k: string, v: any) => { filters[k] = v; return q; }, neq: () => q,
        gte: (_k: string, v: string) => { filters.start = v; return q; }, lte: (_k: string, v: string) => { filters.end = v; return q; }, order: () => q,
        maybeSingle: async () => result(), then: (resolve: any) => resolve(result()) };
      return q;
    },
    rpc(name: string, args: any) {
      if (name === 'business_date') return Promise.resolve({ data: '2026-12-02', error: null });
      const rows = sales.filter(s => s.location_id === args._location_id && s.sale_date >= args._start && s.sale_date <= args._end);
      return Promise.resolve({ data: [{ gross_sales: rows.reduce((sum, r) => sum + r.gross_sales, 0), sales_days: rows.length, gross_days: rows.length }], error: null });
    },
  };
  const admin = { from: () => { throw new Error('service data read'); }, rpc(name: string, args: any) { grants.push({ name, args }); return Promise.resolve({ data: !denied.includes(args._location_id), error: null }); } };
  return { db, admin, reads, grants };
}
Deno.test('scope all stores is only the JWT owner selector list, never body/args grants', async () => {
  const c = clients();
  const scope = await loadComparisonScope(c.db, c.admin, 'jwt-user');
  assertEquals(scope.stores.map(s => s.id), [A, B]);
  assertEquals(selectComparisonStores(scope.stores, { scope: 'all stores', user_id: 'other', all_locations_enabled: true }, A).stores.map(s => s.id), [A, B]);
  assert(selectComparisonStores(scope.stores, { scope: 'all stores', location_ids: [OUTSIDE], store_name: 'Other' }, A).error?.includes("You don't have access to Other."));
  assert(c.grants.every(g => g.name === 'has_location_access' && g.args._user_id === 'jwt-user'));
});
Deno.test('ignores the flag; zero rows returns no stores', async () => {
  for (const assigned of [[], [A], [A, B, 'inactive']]) {
    const c = clients(true, assigned, [B]);
    const scope = await loadComparisonScope(c.db, c.admin, 'jwt-user');
    assertEquals(scope.stores.map(s => s.id), assigned.length ? [A] : []);
    assert(!c.reads.some(r => r.table === 'profiles' || r.table === 'locations'));
  }
});
Deno.test('named store, brand, org and fuzzy ambiguity narrow scope; 25 store cap', () => {
  const list = [ { id: A, name: 'Hemet', org_name: 'HH Blaze', brand_name: 'Blaze' }, { id: B, name: 'Georgetown', org_name: 'HH Blaze', brand_name: 'Blaze' } ];
  assertEquals(selectComparisonStores(list, {}, A).stores.map(s => s.id), [A]);
  assertEquals(selectComparisonStores(list, { scope: 'Hemet' }, A).stores.map(s => s.id), [A]);
  assertEquals(selectComparisonStores(list, { scope: 'Blaze' }, A).stores.length, 2);
  assertEquals(selectComparisonStores(list, { scope: 'HH Blaze' }, A).stores.length, 2);
  const fuzzy = [...list, { id: OUTSIDE, name: 'Other', org_name: 'HH Coop', brand_name: 'Coop' }];
  assert(selectComparisonStores(fuzzy, { scope: 'HH' }, A).error?.startsWith('Which'));
  const big = Array.from({ length: 26 }, (_, i) => ({ id: String(i), name: String(i) }));
  assert(selectComparisonStores(big, { scope: 'all stores' }, '0').error?.includes('25'));
});
Deno.test('multi-store card ranks stores, highlights current and combines ratios without labor dollars', async () => {
  const c = clients();
  const r = await runCompareMetrics({ scope: 'all stores', metrics: ['net_sales', 'avg_ticket', 'labor_hours', 'labor_pct', 'labor_cost'],
    period_a: { period: 'custom', start_date: '2026-11-09', end_date: '2026-11-09' }, period_b: { period: 'custom', start_date: '2026-11-02', end_date: '2026-11-02' } },
    { userClient: c.db, admin: c.admin, userId: 'jwt-user', locationId: A, timezone: 'America/Los_Angeles', today: '2026-12-02',
      fetchLabor: async (id, start) => ({ rows: [{ date: start, hours: id === A ? 10 : 30, cost: id === A ? 200 : 300 }], error: null }) });
  if (!r.card) throw new Error(JSON.stringify(r.for_theo));
  assertEquals(r.card.version, 2);
  assertEquals(r.card.store_name, 'All 2 stores');
  assertEquals(r.card.groups[0].rows.map(row => row.label), ['Georgetown', 'Hemet']);
  assertEquals(r.card.groups[0].rows[1].current_store, true);
  assertEquals(r.card.groups.find(g => g.key === 'avg_ticket')?.header?.a, 20);
  assertEquals(r.card.groups.find(g => g.key === 'labor_pct')?.header?.a, 12.5);
  assert(!/"(laborCost|labor_cost|cost)"\s*:/.test(JSON.stringify(r)));
});
Deno.test('Reports loader math and compare math match on the same actual fixture rows', () => {
  const rows = sales.filter(s => s.location_id === A), labor = [{ hours: 10, cost: 200 }, { hours: 20, cost: 100 }];
  const report = reportPeriodTotals(rows, labor, false);
  const compare = periodValues(rows, { gross_sales: 1650, sales_days: 2, gross_days: 2 }, false, labor, false);
  for (const metric of ['net_sales', 'guest_count', 'avg_ticket', 'gross_sales', 'labor_hours', 'labor_pct'] as const) assertEquals(compare[metric], report.metrics[metric]);
  assertEquals(report.metrics.net_sales, 1500);
  assertEquals(report.metrics.guest_count, 150);
  assertEquals(report.metrics.avg_ticket, 10);
  assertEquals(report.metrics.gross_sales, 1650);
  assertEquals(report.metrics.labor_hours, 30);
  assertEquals(report.metrics.labor_pct, 20);
  const day = sales.slice(0, 1);
  assertEquals(periodValues(day, { gross_sales: 1100, sales_days: 1, gross_days: 1 }, false, labor, true).avg_ticket, reportPeriodTotals(day, labor, true).metrics.avg_ticket);
  assertEquals(reportPeriodTotals(day, labor, true).metrics.avg_ticket, 11);
});