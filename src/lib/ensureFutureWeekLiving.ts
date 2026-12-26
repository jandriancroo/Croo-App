import { DateTime } from 'luxon';
import { supabase } from '@/integrations/supabase/client';
import { fetchStoreClosures } from '@/hooks/useStoreClosures';
import { isDateClosed, type StoreClosures } from '@/lib/storeClosures';

interface GoalRow {
  sale_date?: string;
  override_projection?: number | string | null;
  living_projection?: number | string | null;
  initial_projection?: number | string | null;
}

const positive = (value: unknown) => value != null && Number.isFinite(Number(value)) && Number(value) > 0;

/**
 * Sales projection safety net (Jordan, Dec 25 2026): true when the CURRENT week or a
 * future week has a today-or-future day that is not a marked store closure and whose
 * goal is missing or $0 (override, living and planning all null / <= 0).
 * Past weeks, and past days of the current week, never trigger it.
 */
export function shouldEnsureFutureWeek(weekStart: string, today: string, rows: GoalRow[], closures?: StoreClosures | null): boolean {
  const T = DateTime.fromFormat(today, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
  const start = DateTime.fromFormat(weekStart, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
  if (!T.isValid || !start.isValid || start.weekday !== 1 || weekStart < T.startOf('week').toFormat('yyyy-MM-dd')) return false;
  // Future week: always ask the engine so intervening weeks from today can be filled.
  if (weekStart > T.startOf('week').toFormat('yyyy-MM-dd')) return true;
  return Array.from({ length: 7 }, (_, i) => start.plus({ days: i }).toFormat('yyyy-MM-dd')).some(date => {
    if (date < today) return false;
    if (closures && isDateClosed(date, closures)) return false;
    const row = rows.find(row => row.sale_date === date);
    return ![row?.override_projection, row?.living_projection, row?.initial_projection].some(positive);
  });
}

// Share one in-flight request across the phone day strip and desktop week totals.
const pending = new Map<string, Promise<void>>();
export async function ensureFutureWeekLiving(locationId: string, weekStart: string, today: string, rows: GoalRow[]): Promise<void> {
  if (!shouldEnsureFutureWeek(weekStart, today, rows)) return;
  const key = `${locationId}:${weekStart}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const request = (async () => {
    // A marked closed day with no goal is expected, not missing: don't call the engine for it.
    const closures = await fetchStoreClosures(locationId).catch(() => null);
    if (closures && !closures.tableMissing && !shouldEnsureFutureWeek(weekStart, today, rows, closures)) return;
    const { data, error } = await supabase.functions.invoke('goal-engine', {
      body: { action: 'ensure_living', locationId, weekStart },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
  })();
  pending.set(key, request);
  try { await request; } finally { pending.delete(key); }
}
