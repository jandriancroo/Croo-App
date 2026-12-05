import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: any[]) => (rpc as any)(...a) } }));

import { fetchPeriodCogs, pickReportRow, type PeriodCogsRow } from './periodCogs';

const row = (o: Partial<PeriodCogsRow>): PeriodCogsRow => ({
  count_id: 'c', period_type: 'weekly', period_start: '2026-11-01', period_end: '2026-11-07', sales_end: '2026-11-07',
  begin_count_id: null, beginning: 0, purchases: 0, transfers_in: 0, transfers_out: 0, ending: 0, cogs: 0,
  net_sales: 0, cogs_pct: null, order_count: 0, has_beginning: false, ...o,
});

describe('fetchPeriodCogs', () => {
  beforeEach(() => rpc.mockReset());

  it('calls get_period_cogs with the four named params and numbers the row', async () => {
    rpc.mockResolvedValue({ data: [{ count_id: 'x', beginning: '10.5', cogs: '4', cogs_pct: '28.60', order_count: 3, has_beginning: true }], error: null });
    const rows = await fetchPeriodCogs({ locationId: 'L', start: '2026-10-01', end: '2026-10-31', countId: 'x' });
    expect(rpc).toHaveBeenCalledWith('get_period_cogs', { p_location_id: 'L', p_start: '2026-10-01', p_end: '2026-10-31', p_count_id: 'x' });
    expect(rows[0].beginning).toBe(10.5);
    expect(rows[0].cogs_pct).toBe(28.6);
    expect(rows[0].ending).toBe(0);
  });

  it('sends null count id when none is given', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await fetchPeriodCogs({ locationId: 'L', start: '2026-10-01', end: '2026-10-31' });
    expect(rpc.mock.calls[0][1].p_count_id).toBeNull();
  });

  it('throws the server error (e.g. permission denied)', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(fetchPeriodCogs({ locationId: 'L', start: '2026-10-01', end: '2026-10-31' })).rejects.toMatchObject({ code: '42501' });
  });
});

describe('pickReportRow', () => {
  it('prefers monthly over a later weekly', () => {
    const r = pickReportRow([row({ count_id: 'w', period_end: '2026-11-28' }), row({ count_id: 'm', period_type: 'monthly', period_end: '2026-11-27' })]);
    expect(r?.count_id).toBe('m');
  });
  it('picks the latest of the same type, null when empty', () => {
    expect(pickReportRow([row({ count_id: 'a', period_end: '2026-11-07' }), row({ count_id: 'b', period_end: '2026-11-14' })])?.count_id).toBe('b');
    expect(pickReportRow([])).toBeNull();
  });
});
