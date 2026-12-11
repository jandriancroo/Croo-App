import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { employeeSalaryTable } from '@/lib/salaryRpc';

export interface EmployeeSalaryRow {
  id: string;
  location_id: string;
  weekly_salary: number;
  effective_from: string;
  effective_to: string | null;
}

/**
 * A person's current or upcoming salary (employee_salary, migration 0144; RLS = admins at the booked store)
 * and the stores they are assigned to (the "Book to store" choices). Read-only.
 */
export function useEmployeeSalary(userId: string | null | undefined, today: string, enabled = true) {
  return useQuery({
    queryKey: ['employee-salary', userId ?? null, today],
    enabled: enabled && !!userId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const [sal, locs] = await Promise.all([
        employeeSalaryTable()
          .select('id, location_id, weekly_salary, effective_from, effective_to')
          .eq('user_id', userId)
          .or(`effective_to.is.null,effective_to.gte.${today}`)
          .order('effective_from', { ascending: true }),
        supabase.from('user_locations').select('location_id').eq('user_id', userId as string),
      ]);
      const rows = ((sal.error ? [] : sal.data) ?? []) as EmployeeSalaryRow[];
      const live = rows.filter((r) => r.effective_to == null || r.effective_to >= r.effective_from);
      return {
        current: live[0] ?? null,
        storeIds: ((locs?.data ?? []) as { location_id: string }[]).map((r) => r.location_id),
      };
    },
  });
}
