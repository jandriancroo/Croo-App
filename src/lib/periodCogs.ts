import { supabase } from '@/integrations/supabase/client';

/** One row from public.get_period_cogs (server source of truth for period COGS). */
export interface PeriodCogsRow {
  count_id: string;
  period_type: string;
  period_start: string;
  period_end: string;
  sales_end: string;
  begin_count_id: string | null;
  beginning: number;
  purchases: number;
  transfers_in: number;
  transfers_out: number;
  ending: number;
  cogs: number;
  net_sales: number;
  cogs_pct: number | null;
  order_count: number;
  has_beginning: boolean;
}

const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

/** The only place the app calls get_period_cogs. Throws on server error. */
export async function fetchPeriodCogs(args: {
  locationId: string;
  start: string;
  end: string;
  countId?: string | null;
}): Promise<PeriodCogsRow[]> {
  const { data, error } = await (supabase.rpc as any)('get_period_cogs', {
    p_location_id: args.locationId,
    p_start: args.start,
    p_end: args.end,
    p_count_id: args.countId ?? null,
  });
  if (error) throw error;
  return ((data || []) as any[]).map((r) => ({
    ...r,
    beginning: num(r.beginning),
    purchases: num(r.purchases),
    transfers_in: num(r.transfers_in),
    transfers_out: num(r.transfers_out),
    ending: num(r.ending),
    cogs: num(r.cogs),
    net_sales: num(r.net_sales),
    cogs_pct: r.cogs_pct == null ? null : Number(r.cogs_pct),
    order_count: num(r.order_count),
    has_beginning: !!r.has_beginning,
  }));
}

/** Same pick as Reports: monthly beats weekly, then latest period end. */
export function pickReportRow(rows: PeriodCogsRow[]): PeriodCogsRow | null {
  const rank = (t: string) => (t === 'monthly' ? 0 : t === 'weekly' ? 1 : 2);
  return [...rows].sort((a, b) => rank(a.period_type) - rank(b.period_type) || b.period_end.localeCompare(a.period_end))[0] ?? null;
}

/** Dev-only: logs differences over $1 between the old client math and the server. No writes. */
export function shadowCompareCogs(label: string, client: Record<string, number>, server: Record<string, number>) {
  if (!import.meta.env.DEV) return;
  const diffs = Object.keys(client).filter((k) => k in server && Math.abs(client[k] - server[k]) > 1);
  if (diffs.length) console.debug('[cogs shadow]', label, Object.fromEntries(diffs.map((k) => [k, { client: client[k], server: server[k] }])));
}
