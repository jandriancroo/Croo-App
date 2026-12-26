import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn(async () => ({ data: { success: true }, error: null })) } } }));
import { supabase } from '@/integrations/supabase/client';
import { ensureFutureWeekLiving, shouldEnsureFutureWeek } from './ensureFutureWeekLiving';

describe('future-week Living requests', () => {
  it('refreshes the current week even when every day already has a goal', () => {
    const rows = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map(sale_date => ({ sale_date, living_projection: 100 }));
    expect(shouldEnsureFutureWeek('2026-11-02', '2026-11-04', rows)).toBe(true);
  });
  it('never seeds past weeks', () => {
    expect(shouldEnsureFutureWeek('2026-10-26', '2026-11-04', [])).toBe(false);
  });
  it('always refreshes a future week so stale saved goals can be recalculated', () => {
    const full = Array.from({ length: 7 }, (_, i) => ({ sale_date: `2026-11-${String(9 + i).padStart(2, '0')}`, initial_projection: 100 }));
    expect(shouldEnsureFutureWeek('2026-11-09', '2026-11-04', full)).toBe(true);
  });
  it('calls the engine for the current week', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    await ensureFutureWeekLiving('store-current', '2026-11-02', '2026-11-04', []);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('goal-engine', { body: { action: 'ensure_living', locationId: 'store-current', weekStart: '2026-11-02' } });
  });
  it('shares one ensure request and never sends seed_week', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    await Promise.all([
      ensureFutureWeekLiving('store-share', '2026-11-09', '2026-11-04', []),
      ensureFutureWeekLiving('store-share', '2026-11-09', '2026-11-04', []),
    ]);
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('goal-engine', { body: { action: 'ensure_living', locationId: 'store-share', weekStart: '2026-11-09' } });
  });
  it('does not repeat the engine call for the same store week within the refresh window', async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    await ensureFutureWeekLiving('store-ttl', '2026-11-16', '2026-11-04', []);
    await ensureFutureWeekLiving('store-ttl', '2026-11-16', '2026-11-04', []);
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
  });
});
