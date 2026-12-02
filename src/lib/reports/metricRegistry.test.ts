import { describe, it, expect } from 'vitest';
import { combineMetricTotals, combineSalesTotals, deriveMetricTotals, MAX_COMPARISON_STORES, MAX_PRODUCT_MIX_DAYS, MAX_CHECKLIST_DAYS } from './metricRegistry';
import { periodSalesTotals, periodAvgTicket } from './periodTotals';

const rows = [
  [{ net_sales: 1000, guest_count: 100, gross_sales: 1200, avg_ticket: 11 }],
  [{ net_sales: 3000, guest_count: 100, gross_sales: 3400, avg_ticket: 32 }],
];
describe('shared Reports / Theo metric registry', () => {
  it('combines tickets and labor % as ratios of sums, not averages', () => {
    const stores = rows.map((r, i) => deriveMetricTotals(periodSalesTotals(r), periodAvgTicket(r, true), [{ hours: i ? 30 : 10, cost: i ? 300 : 200 }]));
    const combined = combineMetricTotals(stores);
    expect(combined.net_sales).toBe(4000);
    expect(combined.guest_count).toBe(200);
    expect(combined.avg_ticket).toBe(20);
    expect(combined.labor_hours).toBe(40);
    expect(combined.labor_pct).toBe(12.5);
    expect(combined.gross_sales).toBe(4600);
  });
  it('preserves Reports combined net/guest/gross math on complete, empty and incomplete fixtures', () => {
    const base = rows.map(periodSalesTotals);
    const empty = periodSalesTotals([]);
    const missing = periodSalesTotals([{ net_sales: 100, gross_sales: null }]);
    for (const stores of [base, [...base, empty], [...base, missing], [empty], []]) {
      const oldGross = stores.length > 0 && stores.every(r => r.gross != null || r.salesDays === 0) && stores.some(r => r.gross != null)
        ? stores.reduce((s, r) => s + (r.gross ?? 0), 0) : null;
      expect(combineSalesTotals(stores)).toEqual({ net: stores.reduce((s, r) => s + r.net, 0), guests: stores.reduce((s, r) => s + r.guests, 0), gross: oldGross,
        grossDays: stores.reduce((s, r) => s + r.grossDays, 0), salesDays: stores.reduce((s, r) => s + r.salesDays, 0) });
    }
    expect(combineSalesTotals([...base, empty]).gross).toBe(4600);
    expect(combineSalesTotals([...base, missing]).gross).toBeNull();
  });
  it('missing labor permission hides combined labor, never pretends it is zero', () => {
    const allowed = deriveMetricTotals(periodSalesTotals(rows[0]), 11, [{ hours: 10, cost: 200 }]);
    const denied = deriveMetricTotals(periodSalesTotals(rows[1]), 32, null);
    expect(combineMetricTotals([allowed, denied]).labor_pct).toBeNull();
    expect(combineMetricTotals([allowed, denied]).labor_hours).toBeNull();
  });
  it('keeps the stated caps', () => {
    expect(MAX_COMPARISON_STORES).toBe(25);
    expect(MAX_PRODUCT_MIX_DAYS).toBe(31);
    expect(MAX_CHECKLIST_DAYS).toBe(14);
  });
});