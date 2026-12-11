import { useQuery } from '@tanstack/react-query';
import { salaryRpc } from '@/lib/salaryRpc';
import { indexSalaryLabor, EMPTY_SALARY_INDEX, type SalaryIndex, type SalaryLaborDay } from '@/lib/salaryLabor';

/**
 * The ONE client read of salary labor: public.get_salary_labor (server math, migration 0144).
 * Managers+ at the store get rows; everyone else (and any error, e.g. before 0144 is applied) gets none.
 */
export function useSalaryLabor(locationId: string | null | undefined, start: string | null, end: string | null): SalaryIndex {
  const { data } = useQuery({
    queryKey: ['salary-labor', locationId ?? null, start, end],
    enabled: !!locationId && !!start && !!end,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    queryFn: async (): Promise<SalaryIndex> => {
      const { data, error } = await salaryRpc('get_salary_labor', { _location_id: locationId, _start: start, _end: end });
      if (error || !Array.isArray(data)) return EMPTY_SALARY_INDEX;
      return indexSalaryLabor(data as SalaryLaborDay[]);
    },
  });
  return data ?? EMPTY_SALARY_INDEX;
}
