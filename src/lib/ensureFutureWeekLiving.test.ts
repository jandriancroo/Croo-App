import { describe, expect, it, vi } from 'vitest';
vi.mock('@/hooks/useStoreClosures', () => ({ fetchStoreClosures: vi.fn(async () => ({ oneOff: [], holidayKeys: [], tableMissing: false })) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn(async () => ({ data: { success: true }, error: null })) } } }));
import { supabase } from '@/integrations/supabase/client';
import { fetchStoreClosures } from '@/hooks/useStoreClosures';
import { ensureFutureWeekLiving, shouldEnsureFutureWeek } from './ensureFutureWeekLiving';

const full = Array.from({ length: 7 }, (_, i) => ({ sale_date: `2026-11-${String(9 + i).padStart(2, '0')}`, initial_projection: 100 }));
describe('future-week Living requests', () => {
  it('seeds the current week when today or a later day is missing (safety net)', () => {
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', [])).toBe(true);
  });
  it('current week: past days missing never trigger it', () => {
    const rows = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map(sale_date => ({ sale_date, living_projection: 100 }));
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', rows)).toBe(false);
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', rows.filter(r => r.sale_date !== '2026-11-04'))).toBe(true);
  });
  it('a $0 goal counts as missing; a manager override or planning goal does not', () => {
    const rows = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map(sale_date => ({ sale_date, living_projection: 100 }));
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', rows.map(r => r.sale_date === '2026-11-05' ? { ...r, living_projection: 0 } : r))).toBe(true);
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', [
      { sale_date: '2026-11-04', living_projection: 100 },
      { sale_date: '2026-11-05', override_projection: 50 },
      { sale_date: '2026-11-06', living_projection: 100 },
      { sale_date: '2026-11-07', initial_projection: 80 },
      { sale_date: '2026-11-08', living_projection: 100 },
    ])).toBe(false);
  });
  it('marked closed days never trigger the current-week safety net', () => {
    const current = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map(sale_date => ({ sale_date, living_projection: 100 }));
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', current.filter(r => r.sale_date !== '2026-11-06'))).toBe(true);
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', current.filter(r => r.sale_date !== '2026-11-06'), { oneOff: [{ closure_date: '2026-11-06' }], holidayKeys: [] })).toBe(false);
  });
  it('does not call the engine when the only missing current-week day is a marked closure', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    vi.mocked(fetchStoreClosures).mockResolvedValueOnce({ oneOff: [{ closure_date: '2026-11-06', label: null }], holidayKeys: [], tableMissing: false });
    const current = ['2026-11-04', '2026-11-05', '2026-11-07', '2026-11-08'].map(sale_date => ({ sale_date, living_projection: 100 }));
    await ensureFutureWeekLiving('store', '2026-11-02', '2026-11-04', current);
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });
  it('calls the engine for the current week', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    await ensureFutureWeekLiving('store', '2026-11-02', '2026-11-04', []);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('goal-engine', { body: { action: 'ensure_living', locationId: 'store', weekStart: '2026-11-02' } });
  });
  it('never seeds past weeks', () => {
    expect(shouldEnsureFutureWeek('2026-10-26', '2026-11-04', [])).toBe(false);
  });
  it('always seeds a future week so intervening days from today can be filled', () => {
    expect(shouldEnsureFutureWeek('2026-11-09', '2026-11-04', full)).toBe(true);
    expect(shouldEnsureFutureWeek('2026-11-09', '2026-11-04', full.slice(1))).toBe(true);
  });
  it('never treats legacy projected_sales as an engine goal', () => {
    expect(shouldEnsureFutureWeek('2026-11-09', '2026-11-04', full.map(row => ({ sale_date: row.sale_date })))).toBe(true);
  });
  it('shares one ensure request and never sends seed_week', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    await Promise.all([ensureFutureWeekLiving('store', '2026-11-09', '2026-11-04', []), ensureFutureWeekLiving('store', '2026-11-09', '2026-11-04', [])]);
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('goal-engine', { body: { action: 'ensure_living', locationId: 'store', weekStart: '2026-11-09' } });
  });
});