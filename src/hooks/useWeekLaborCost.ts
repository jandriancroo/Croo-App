import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useScheduleLaborRules } from '@/hooks/useScheduleLaborRules';
import { DEFAULT_WAGE, weekLaborCost, type PayShift } from '@/utils/laborCost';
import { useSalaryLabor } from '@/hooks/useSalaryLabor';
import { addSalaryToWeekPay, isSalariedOn, shiftDate } from '@/lib/salaryLabor';
import {
  hiddenShiftKey, indexHiddenLabor, indexVisibleWages, mergeHiddenLabor, wageLadderRpc,
  type HiddenLaborDay, type VisibleWageRow,
} from '@/lib/scheduleWageVisibility';

interface WageShift extends PayShift { id: string }
interface WageProfile { id: string; hourly_wage?: number | null }
type WageMode = 'full' | 'blended' | 'none';

const EMPTY_HIDDEN = new Set<string>();
const EMPTY_DOLLARS = new Map<string, number>();

/**
 * The ONE client read of scheduled pay: per-shift wage (wage on the shift date -> profile -> $15)
 * plus the store's rules, fed through weekLaborCost. Pass the WEEK's shifts.
 * Salary (0144): the server's per-day salary dollars are added to each day, and a salaried person's
 * shifts cost $0 that day (same as _schedule_week_labor_check). No salary math here.
 * coverDates: dates that must get salary even with no shifts (the visible week / day).
 *
 * Wage ladder (0144, opts.wageMode 'full' = managers and up): wages come from get_visible_wages_batch, so
 * people the viewer may not see have NO wage on the client (canSeePay false -> hours only). Their real cost
 * comes from get_schedule_hidden_labor and is added to the day / week totals only (never per person), so
 * totals are the real cost for every viewer. If the 0144 RPCs aren't there yet (not applied), it falls back
 * to the pre-0144 reads with everyone visible, exactly as before. 'blended' / 'none' / no opts: unchanged.
 */
export function useWeekLaborCost(
  shifts: WageShift[],
  profiles: WageProfile[],
  locationId: string | null | undefined,
  coverDates: string[] = [],
  opts: { wageMode?: WageMode } = {},
) {
  const ladder = opts.wageMode === 'full';
  const { data: rules } = useScheduleLaborRules(locationId);
  const coverKey = coverDates.join(',');
  const [salStart, salEnd] = useMemo(() => {
    const all = [...shifts.map((s) => s.shift_date), ...coverDates].filter(Boolean).sort();
    if (all.length === 0) return [null, null] as const;
    const start = all[0];
    const last = all[all.length - 1];
    return [start, last > shiftDate(start, 62) ? shiftDate(start, 62) : last] as const;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shifts, coverKey]);
  const salary = useSalaryLabor(locationId, salStart, salEnd);
  const pairs = useMemo(() => {
    const set = new Set<string>();
    for (const s of shifts) if (s.user_id) set.add(`${s.user_id}|${s.shift_date}`);
    return [...set].sort();
  }, [shifts]);

  const { data: wageData, isLoading } = useQuery({
    queryKey: ['shift-wages', ladder ? 'ladder' : 'legacy', locationId ?? null, pairs.join(',')],
    enabled: pairs.length > 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async (): Promise<{ wages: Record<string, number>; hidden: Set<string>; ladder: boolean }> => {
      const out: Record<string, number> = {};
      if (ladder) {
        const byDate = new Map<string, string[]>();
        for (const k of pairs) {
          const [uid, date] = k.split('|');
          byDate.set(date, [...(byDate.get(date) ?? []), uid]);
        }
        const results = await Promise.all([...byDate].map(async ([date, ids]) => ({
          date,
          res: await wageLadderRpc('get_visible_wages_batch', { p_user_ids: ids, p_date: date, ...(locationId ? { _location_id: locationId } : {}) }),
        })));
        if (results.every((r) => !r.res.error && Array.isArray(r.res.data))) {
          const hidden = new Set<string>();
          for (const { date, res } of results) {
            const idx = indexVisibleWages(res.data as VisibleWageRow[]);
            idx.wages.forEach((w, uid) => { out[`${uid}|${date}`] = w; });
            idx.hidden.forEach((uid) => hidden.add(uid));
          }
          return { wages: out, hidden, ladder: true };
        }
        // 0144 not applied yet: the pre-0144 read below, everyone visible as before.
      }
      await Promise.all(pairs.map(async (k) => {
        const [uid, date] = k.split('|');
        const { data, error } = await supabase.rpc('get_current_wage', { p_user_id: uid, p_date: date, ...(locationId ? { _location_id: locationId } : {}) });
        if (!error && data != null) out[k] = Number(data);
      }));
      return { wages: out, hidden: EMPTY_HIDDEN, ladder: false };
    },
  });
  const wageMap = wageData?.wages ?? {};
  const hidden = wageData?.hidden ?? EMPTY_HIDDEN;
  const ladderLive = ladder && !!wageData?.ladder;

  const hiddenKey = useMemo(() => hiddenShiftKey(shifts, hidden), [shifts, hidden]);
  const { data: hiddenDollars = EMPTY_DOLLARS } = useQuery({
    queryKey: ['schedule-hidden-labor', locationId ?? null, salStart, salEnd, hiddenKey],
    enabled: ladderLive && !!locationId && !!salStart && !!salEnd,
    staleTime: 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await wageLadderRpc('get_schedule_hidden_labor', { _location_id: locationId, _start: salStart, _end: salEnd });
      if (error || !Array.isArray(data)) return EMPTY_DOLLARS;
      return indexHiddenLabor(data as HiddenLaborDay[]);
    },
  });

  /** May this viewer see this person's pay? false = hours only (no $, no placeholder, no "wage missing"). */
  const canSeePay = (userId: string | null | undefined): boolean => !!userId && !hidden.has(userId);

  /** A visible person's wage for the day (0 while salaried). Hidden people: 0 here, their cost is in the totals only. */
  const wageFor = (userId: string | null | undefined, date: string): number => {
    if (!userId) return DEFAULT_WAGE;
    if (hidden.has(userId)) return 0;
    if (isSalariedOn(salary, userId, date)) return 0;
    return wageMap[`${userId}|${date}`] ?? profiles.find((p) => p.id === userId)?.hourly_wage ?? DEFAULT_WAGE;
  };

  const pay = useMemo(() => {
    const base = addSalaryToWeekPay(weekLaborCost(shifts.map((s) => ({ ...s, wage: wageFor(s.user_id, s.shift_date) })), rules ?? null), salary);
    return ladderLive ? mergeHiddenLabor(base, hiddenDollars, hidden) : base;
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shifts, profiles, wageMap, rules, salary, hidden, hiddenDollars, ladderLive],
  );

  /** Hourly-slot charts only (spreading a day's cost over its hours): the hidden people's average real rate that
   * day (their server dollars / their hours), so the slots add up to the real day total. Never shown per person. */
  const slotWageFor = (userId: string | null | undefined, date: string): number => {
    if (!userId || !hidden.has(userId)) return wageFor(userId, date);
    const hiddenHours = weekLaborCost(shifts.filter((s) => s.user_id && hidden.has(s.user_id)).map((s) => ({ ...s, wage: 0 })), rules ?? null)
      .days.find((d) => d.date === date)?.hours ?? 0;
    return hiddenHours > 0 ? (hiddenDollars.get(date) ?? 0) / hiddenHours : 0;
  };

  return { pay, rules: rules ?? null, wageFor, canSeePay, slotWageFor, isLoadingWages: isLoading };
}
