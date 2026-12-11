import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useScheduleLaborRules } from '@/hooks/useScheduleLaborRules';
import { DEFAULT_WAGE, weekLaborCost, type PayShift } from '@/utils/laborCost';
import { useSalaryLabor } from '@/hooks/useSalaryLabor';
import { addSalaryToWeekPay, isSalariedOn, shiftDate } from '@/lib/salaryLabor';

interface WageShift extends PayShift { id: string }
interface WageProfile { id: string; hourly_wage?: number | null }

/**
 * The ONE client read of scheduled pay: per-shift wage (wage on the shift date -> profile -> $15)
 * plus the store's rules, fed through weekLaborCost. Pass the WEEK's shifts.
 * Salary (0144): the server's per-day salary dollars are added to each day, and a salaried person's
 * shifts cost $0 that day (same as _schedule_week_labor_check). No salary math here.
 * coverDates: dates that must get salary even with no shifts (the visible week / day).
 */
export function useWeekLaborCost(shifts: WageShift[], profiles: WageProfile[], locationId: string | null | undefined, coverDates: string[] = []) {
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

  const { data: wageMap = {}, isLoading } = useQuery({
    queryKey: ['shift-wages', locationId ?? null, pairs.join(',')],
    enabled: pairs.length > 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async () => {
      const out: Record<string, number> = {};
      await Promise.all(pairs.map(async (k) => {
        const [uid, date] = k.split('|');
        const { data, error } = await supabase.rpc('get_current_wage', { p_user_id: uid, p_date: date, ...(locationId ? { _location_id: locationId } : {}) });
        if (!error && data != null) out[k] = Number(data);
      }));
      return out;
    },
  });

  const wageFor = (userId: string | null | undefined, date: string): number => {
    if (!userId) return DEFAULT_WAGE;
    if (isSalariedOn(salary, userId, date)) return 0;
    return wageMap[`${userId}|${date}`] ?? profiles.find((p) => p.id === userId)?.hourly_wage ?? DEFAULT_WAGE;
  };

  const pay = useMemo(
    () => addSalaryToWeekPay(weekLaborCost(shifts.map((s) => ({ ...s, wage: wageFor(s.user_id, s.shift_date) })), rules ?? null), salary),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shifts, profiles, wageMap, rules, salary],
  );

  return { pay, rules: rules ?? null, wageFor, isLoadingWages: isLoading };
}
