// Reports / Theo single source of truth. Pure, import-free; edge copy must be byte-identical.
export type MetricUnit = 'usd' | 'pct' | 'hours' | 'count';
export const MAX_SALES_DAYS = 400;
export const MAX_PRODUCT_MIX_DAYS = 31;
export const MAX_CHECKLIST_DAYS = 14;
export const MAX_COMPARISON_STORES = 25;
export const GROSS_FOOTNOTE = 'Gross = net + discounts, comps, promos and refunds. Tax and tips excluded.';
export const UNIT_SYMBOLS = { usd: '$', pct: '%', hours: 'h', count: '' } as const;
export const REPORT_BLOCKS = {
  sales: { title: 'Sales Total', unit: 'usd' },
  gross_sales: { title: 'Gross Sales Total', unit: 'usd', footnote: GROSS_FOOTNOTE },
  labor: { title: 'Gross Labor', unit: 'hours' },
} as const;
export const METRIC_REGISTRY = {
  net_sales: { label: 'Net sales', unit: 'usd', decimals: 2, block: 'sales', combine: 'sum', cap: MAX_SALES_DAYS, aliases: ['sales', 'net'] },
  gross_sales: { label: 'Gross sales', unit: 'usd', decimals: 2, block: 'gross_sales', combine: 'sum', cap: MAX_SALES_DAYS, aliases: ['gross'] },
  labor_hours: { label: 'Labor hours', unit: 'hours', decimals: 1, block: 'labor', combine: 'sum', cap: MAX_SALES_DAYS, aliases: ['hours'] },
  labor_pct: { label: 'Labor %', unit: 'pct', decimals: 1, block: 'labor', combine: 'ratio_of_sums', cap: MAX_SALES_DAYS, aliases: ['labor_percent', 'labor_percentage'] },
  guest_count: { label: 'Guests', unit: 'count', decimals: 0, block: 'sales', combine: 'sum', cap: MAX_SALES_DAYS, aliases: ['guests', 'guest_counts'] },
  avg_ticket: { label: 'Avg ticket', unit: 'usd', decimals: 2, block: 'sales', combine: 'ratio_of_sums', cap: MAX_SALES_DAYS, aliases: ['ticket', 'average_ticket'] },
  product_mix: { label: 'Product mix', unit: 'usd', decimals: 2, block: 'sales', combine: 'sum', cap: MAX_PRODUCT_MIX_DAYS, aliases: ['pmix', 'items'] },
  checklist_completion: { label: 'Checklist completion', unit: 'pct', decimals: 0, block: 'tasks_history', combine: 'ratio_of_sums', cap: MAX_CHECKLIST_DAYS, aliases: ['checklists', 'checklist'] },
} as const;
export type CompareMetric = keyof typeof METRIC_REGISTRY;
export const COMPARE_METRIC_KEYS = Object.keys(METRIC_REGISTRY) as CompareMetric[];
export const REFUSED_METRICS: Record<string, string> = {
  labor_cost: "Labor dollars aren't shown on the comparison card. Ask for labor hours or labor %.",
  labor_dollars: "Labor dollars aren't shown on the comparison card. Ask for labor hours or labor %.",
  wages: "Labor dollars aren't shown on the comparison card. Ask for labor hours or labor %.",
  wage: "Labor dollars aren't shown on the comparison card. Ask for labor hours or labor %.",
  inventory: "Inventory and food cost aren't available in Theo yet.",
  cogs: "Inventory and food cost aren't available in Theo yet.",
  food_cost: "Inventory and food cost aren't available in Theo yet.",
};
export function normalizeMetrics(raw: unknown): { metrics: CompareMetric[]; refused: string[] } {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const metrics: CompareMetric[] = [], refused: string[] = [];
  for (const value of list) {
    const key = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (REFUSED_METRICS[key]) { if (!refused.includes(REFUSED_METRICS[key])) refused.push(REFUSED_METRICS[key]); continue; }
    const matches: CompareMetric[] = key === 'labor' ? ['labor_hours', 'labor_pct'] : COMPARE_METRIC_KEYS.filter(m => m === key || (METRIC_REGISTRY[m].aliases as readonly string[]).includes(key));
    for (const metric of matches) if (!metrics.includes(metric)) metrics.push(metric);
  }
  return { metrics, refused };
}
export interface SalesTotals { net: number; guests: number; gross: number | null; grossDays: number; salesDays: number }
/** Exactly the Reports combined gross hide rule, including stores with no selling days. */
export function combineSalesTotals(stores: SalesTotals[]): SalesTotals {
  return {
    net: stores.reduce((s, r) => s + r.net, 0), guests: stores.reduce((s, r) => s + r.guests, 0),
    gross: stores.length > 0 && stores.every(r => r.gross != null || r.salesDays === 0) && stores.some(r => r.gross != null)
      ? stores.reduce((s, r) => s + (r.gross ?? 0), 0) : null,
    grossDays: stores.reduce((s, r) => s + r.grossDays, 0), salesDays: stores.reduce((s, r) => s + r.salesDays, 0),
  };
}
export interface MetricTotals {
  net_sales: number | null; gross_sales: number | null; guest_count: number | null; avg_ticket: number | null;
  labor_hours: number | null; labor_pct: number | null;
  // Internal ratio input only. Never serialize this object into a card/tool result.
  laborCost: number | null; salesDays: number; grossDays: number;
}
export function sumLaborRows(labor: { hours: number; cost: number }[] | null): { hours: number; cost: number } | null {
  return labor == null ? null : labor.reduce((sum, r) => ({ hours: sum.hours + (Number(r.hours) || 0), cost: sum.cost + (Number(r.cost) || 0) }), { hours: 0, cost: 0 });
}
export function deriveMetricTotals(sales: SalesTotals & { rowDays: number }, ticket: number | null, labor: { hours: number; cost: number }[] | null): MetricTotals {
  const totals = sumLaborRows(labor);
  const hours = totals?.hours ?? null, cost = totals?.cost ?? null;
  const hasLabor = hours != null && cost != null && (hours > 0 || cost > 0);
  return { salesDays: sales.salesDays, grossDays: sales.grossDays, net_sales: sales.rowDays ? sales.net : null, guest_count: sales.rowDays ? sales.guests : null, gross_sales: sales.gross, avg_ticket: ticket,
    labor_hours: hasLabor ? hours : null, laborCost: hasLabor ? cost : null, labor_pct: hasLabor && cost > 0 && sales.net > 0 ? cost / sales.net * 100 : null };
}
/** Ratios use sums, never averages of store percentages/tickets. Missing permissions stay missing. */
export function combineMetricTotals(stores: MetricTotals[]): MetricTotals {
  const sum = (key: keyof MetricTotals) => stores.length && stores.every(r => r[key] != null) ? stores.reduce((s, r) => s + (r[key] ?? 0), 0) : null;
  const net = sum('net_sales'), guests = sum('guest_count'), cost = sum('laborCost');
  const sales = combineSalesTotals(stores.map(r => ({ net: r.net_sales ?? 0, guests: r.guest_count ?? 0, gross: r.gross_sales, salesDays: r.salesDays, grossDays: r.grossDays })));
  return { salesDays: sales.salesDays, grossDays: sales.grossDays, net_sales: net, guest_count: guests, gross_sales: sales.gross, labor_hours: sum('labor_hours'), laborCost: cost,
    avg_ticket: net != null && net > 0 && guests != null && guests > 0 ? net / guests : null,
    labor_pct: net != null && net > 0 && cost != null && cost > 0 ? cost / net * 100 : null };
}
/** Product mix aggregation shared by every comparison shape. */
export function aggregateMix(rows: any[]): { items: Map<string, { quantity: number; sales: number }>; daysWithMix: number; days: number; net: number } {
  const items = new Map<string, { quantity: number; sales: number }>();
  let daysWithMix = 0, net = 0;
  for (const row of rows || []) {
    net += Number(row.net_sales) || 0;
    if (Array.isArray(row.product_mix) && row.product_mix.length > 0) daysWithMix++;
    if (!Array.isArray(row.product_mix)) continue;
    for (const item of row.product_mix) {
      const name = String(item?.itemName || item?.name || item?.item_name || 'Unknown');
      const cur = items.get(name) || { quantity: 0, sales: 0 };
      cur.quantity += Number(item?.quantity || item?.qty || item?.count || 0);
      cur.sales += Number(item?.netSales || item?.sales || item?.net_sales || 0);
      items.set(name, cur);
    }
  }
  return { items, daysWithMix, days: (rows || []).length, net };
}
export function mixShare(sales: number | null, periodNet: number): number | null { return sales != null && periodNet > 0 ? sales / periodNet * 100 : null; }