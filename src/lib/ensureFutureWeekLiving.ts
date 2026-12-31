import { DateTime } from 'luxon';
import { supabase } from '@/integrations/supabase/client';

interface GoalRow {
  sale_date?: string;
  override_projection?: number | string | null;
  living_projection?: number | string | null;
  initial_projection?: number | string | null;
}

/**
 * True for the current week or a future week. Past weeks never trigger a refresh.
 * The engine recalculates non-overridden living from today through the opened week.
 */
export function shouldEnsureFutureWeek(weekStart: string, today: string, _rows?: GoalRow[]): boolean {
  const T = DateTime.fromFormat(today, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
  const start = DateTime.fromFormat(weekStart, 'yyyy-MM-dd', { zone: 'America/Los_Angeles' });
  if (!T.isValid || !start.isValid || start.weekday !== 1 || weekStart < T.startOf('week').toFormat('yyyy-MM-dd')) return false;
  return true;
}

// Share one in-flight request across the phone day strip, desktop week totals, popup, and dashboard.
const pending = new Map<string, Promise<void>>();
const refreshedAt = new Map<string, number>();
const REFRESH_TTL_MS = 5 * 60 * 1000;
export async function ensureFutureWeekLiving(locationId: string, weekStart: string, today: string, rows: GoalRow[]): Promise<void> {
  if (!shouldEnsureFutureWeek(weekStart, today, rows)) return;
  const key = `${locationId}:${weekStart}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const last = refreshedAt.get(key) ?? 0;
  if (Date.now() - last < REFRESH_TTL_MS) return;
  const request = (async () => {
    const { data, error } = await supabase.functions.invoke('goal-engine', {
      body: { action: 'ensure_living', locationId, weekStart },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    refreshedAt.set(key, Date.now());
  })();
  pending.set(key, request);
  try { await request; } finally { pending.delete(key); }
}
