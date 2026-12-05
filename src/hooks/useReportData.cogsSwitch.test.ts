import { describe, it, expect, vi } from 'vitest';

let rejectCogs = false;
const rpc = vi.fn(async (name: string) => {
  if (name === 'get_period_cogs' && rejectCogs) throw new Error('42501 permission denied for function get_period_cogs');
  return { data: [], error: null };
});
// Chainable read-only stub: every query resolves to no rows.
const chain: any = new Proxy(function () {}, {
  get: (_t, p) => (p === 'then' ? (res: any) => res({ data: [], error: null }) : () => chain),
  apply: () => chain,
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => chain, rpc: (...a: any[]) => (rpc as any)(...a) } }));
vi.mock('@/hooks/useStoreLabor', () => ({ fetchStoreLabor: vi.fn().mockResolvedValue([]) }));

import { FEATURE_FLAGS } from '@/config/featureFlags';
import { fetchLocationData } from './useReportData';

describe('Reports COGS switch', () => {
  it('is off by default', () => {
    expect(FEATURE_FLAGS.USE_SERVER_COGS).toBe(false);
  });
  it('off = old client path; get_period_cogs is never called', async () => {
    const d = await fetchLocationData('loc', '2026-11-01', '2026-11-30');
    expect(rpc).not.toHaveBeenCalledWith('get_period_cogs', expect.anything());
    expect(d.inventory.cogs).toBe(0);
  });
  it('on + server error = report still resolves with the client totals', async () => {
    const prev = FEATURE_FLAGS.USE_SERVER_COGS;
    (FEATURE_FLAGS as any).USE_SERVER_COGS = true;
    rejectCogs = true;
    try {
      const d = await fetchLocationData('loc', '2026-11-01', '2026-11-30');
      expect(rpc).toHaveBeenCalledWith('get_period_cogs', expect.anything());
      expect(d.inventory.cogs).toBe(0);
      expect(d.inventory.cogsPct).toBe(0);
    } finally {
      rejectCogs = false;
      (FEATURE_FLAGS as any).USE_SERVER_COGS = prev;
    }
  });
});
