/**
 * Wage ladder on the schedule (Salary v2, migration 0144; Jordan 2026-12-12).
 * Per-person dollars show only for the viewer and the people the ladder lets them see
 * (public.get_visible_wages_batch: can_view + real wage, NULL when hidden). Everyone else shows hours only.
 * Day / Week totals stay real: the app prices the people it can see itself (incl. unsaved edits) and adds the
 * server's real cost of the people it can't see (public.get_schedule_hidden_labor: per day, never per person).
 * No wage or salary math here: only merging server numbers.
 */
import { supabase } from '@/integrations/supabase/client';
import type { WeekPay } from '@/utils/laborCost';

type RpcResult = { data: unknown; error: { message: string } | null };
export type WageLadderRpc = 'get_visible_wages_batch' | 'get_schedule_hidden_labor';

/** 0144 RPCs are not in the generated Supabase types until Lovable regenerates them after the migration is applied. */
export function wageLadderRpc(fn: WageLadderRpc, args: Record<string, unknown>): Promise<RpcResult> {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<RpcResult>)(fn, args);
}

/** One row of public.get_visible_wages_batch. */
export interface VisibleWageRow { user_id: string; can_view: boolean; hourly_wage: number | string | null }

/** user_id -> real wage for people the viewer may see; hidden ids listed separately (never a placeholder wage). */
export function indexVisibleWages(rows: VisibleWageRow[] | null | undefined): { wages: Map<string, number>; hidden: Set<string> } {
  const wages = new Map<string, number>();
  const hidden = new Set<string>();
  for (const r of rows ?? []) {
    if (!r?.user_id) continue;
    if (r.can_view === true && r.hourly_wage != null && Number.isFinite(Number(r.hourly_wage))) wages.set(r.user_id, Number(r.hourly_wage));
    else hidden.add(r.user_id);
  }
  return { wages, hidden };
}

/** One row of public.get_schedule_hidden_labor (aggregate of the people the viewer can't see). */
export interface HiddenLaborDay { labor_date: string; hidden_hours: number | string; hidden_dollars: number | string }

export function indexHiddenLabor(rows: HiddenLaborDay[] | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows ?? []) {
    if (!r?.labor_date) continue;
    const v = Number(r.hidden_dollars) || 0;
    if (v) out.set(String(r.labor_date).slice(0, 10), v);
  }
  return out;
}

/**
 * Week pay of the visible people (+ hidden people's hours at $0, so hours stay exact incl. unsaved edits)
 * + the server's real dollars for the hidden people per day. Hidden people are removed from `people`, so no
 * per-person number can ever be read for them.
 */
export function mergeHiddenLabor(pay: WeekPay, hiddenDollars: Map<string, number>, hiddenUsers: Set<string>): WeekPay {
  const people = hiddenUsers.size ? pay.people.filter((p) => !hiddenUsers.has(p.user_id)) : pay.people;
  if (hiddenDollars.size === 0) return people === pay.people ? pay : { ...pay, people };
  const days = new Map(pay.days.map((d) => [d.date, { ...d }]));
  let added = 0;
  for (const [date, dollars] of hiddenDollars) {
    const d = days.get(date) ?? { date, hours: 0, cost: 0 };
    d.cost += dollars;
    days.set(date, d);
    added += dollars;
  }
  return { ...pay, people, total_cost: pay.total_cost + added, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

/** Change key for the hidden people's saved shifts, so their server cost refetches after an edit is saved. */
export function hiddenShiftKey(
  shifts: { id: string; user_id: string | null; shift_date: string; start_time: string; end_time: string; is_time_off?: boolean | null; is_phantom?: boolean | null }[],
  hidden: Set<string>,
): string {
  return shifts
    .filter((s) => s.user_id && hidden.has(s.user_id))
    .map((s) => [s.id, s.user_id, s.shift_date, s.start_time, s.end_time, s.is_time_off ? 1 : 0, s.is_phantom ? 1 : 0].join('|'))
    .sort()
    .join(',');
}

/**
 * Roster wages for the schedule rows. 'full' (managers and up): get_visible_wages_batch, so a person the viewer may
 * not see comes back visible=false with NO wage; falls back to the pre-0144 get_current_wages_batch (everyone
 * visible, as before) if 0144 isn't applied yet. 'blended' (Scheduling Manager): the store blended rate as before.
 */
export async function fetchScheduleWages(
  userIds: string[],
  locationId: string | null | undefined,
  wageMode: 'full' | 'blended' | 'none',
  date?: string,
): Promise<Map<string, { wage: number | null; visible: boolean }>> {
  const out = new Map<string, { wage: number | null; visible: boolean }>();
  if (wageMode === 'none' || userIds.length === 0) return out;
  if (wageMode === 'full') {
    const { data, error } = await wageLadderRpc('get_visible_wages_batch', { p_user_ids: userIds, _location_id: locationId ?? null, ...(date ? { p_date: date } : {}) });
    if (!error && Array.isArray(data)) {
      const idx = indexVisibleWages(data as VisibleWageRow[]);
      for (const id of userIds) out.set(id, idx.hidden.has(id) ? { wage: null, visible: false } : { wage: idx.wages.get(id) ?? null, visible: true });
      return out;
    }
  }
  const { data } = await supabase.rpc('get_current_wages_batch', { p_user_ids: userIds, _location_id: locationId ?? undefined, ...(date ? { p_date: date } : {}) });
  for (const w of ((data || []) as { user_id: string; hourly_wage: number | null }[])) {
    out.set(w.user_id, { wage: w.hourly_wage == null ? null : Number(w.hourly_wage), visible: true });
  }
  return out;
}

/** The schedule row's wage fields: hidden people get no wage at all (hours only), never a placeholder. */
export function scheduleWageFields(
  wages: Map<string, { wage: number | null; visible: boolean }>,
  userId: string,
  wageMode: 'full' | 'blended' | 'none',
): { hourly_wage: number | undefined; wage_visible: boolean | undefined } {
  if (wageMode === 'none') return { hourly_wage: undefined, wage_visible: undefined };
  const w = wages.get(userId);
  if (w && !w.visible) return { hourly_wage: undefined, wage_visible: false };
  return { hourly_wage: w?.wage ?? 15, wage_visible: wageMode === 'full' ? true : undefined };
}
