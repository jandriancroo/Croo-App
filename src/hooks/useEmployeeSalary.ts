import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { employeeSalaryTable } from '@/lib/salaryRpc';

export interface EmployeeSalarySplit {
  location_id: string;
  percentage: number;
}

export interface EmployeeSalaryRow {
  id: string;
  /** Home store (its clock decides "today"); always one of the splits. */
  location_id: string;
  weekly_salary: number;
  effective_from: string;
  effective_to: string | null;
  /** Store shares for this salary period (total 100). */
  splits: EmployeeSalarySplit[];
}

type RawRow = Omit<EmployeeSalaryRow, 'splits'> & { employee_salary_split?: { location_id: string; percentage: number | string }[] | null };

/** Splits of a raw employee_salary row; a row with none listed books 100% to its home store. */
export function salarySplitsOf(row: RawRow): EmployeeSalarySplit[] {
  const s = row.employee_salary_split ?? [];
  return s.length > 0
    ? s.map((x) => ({ location_id: x.location_id, percentage: Number(x.percentage) }))
    : [{ location_id: row.location_id, percentage: 100 }];
}

/** Current-or-upcoming salary period from rows ordered by start date (empty "called off" rows skipped). */
export function pickCurrentSalary(rows: RawRow[]): EmployeeSalaryRow | null {
  const live = rows.filter((r) => r.effective_to == null || r.effective_to >= r.effective_from);
  const r = live[0];
  return r ? { id: r.id, location_id: r.location_id, weekly_salary: Number(r.weekly_salary), effective_from: r.effective_from, effective_to: r.effective_to, splits: salarySplitsOf(r) } : null;
}

/** Read the current/upcoming salary for one person (RLS = the wage ladder; hidden -> null). */
export async function fetchCurrentSalary(userId: string, today: string): Promise<EmployeeSalaryRow | null> {
  const sal = await employeeSalaryTable()
    .select('id, location_id, weekly_salary, effective_from, effective_to, employee_salary_split(location_id, percentage)')
    .eq('user_id', userId)
    .or(`effective_to.is.null,effective_to.gte.${today}`)
    .order('effective_from', { ascending: true });
  return pickCurrentSalary(((sal.error ? [] : sal.data) ?? []) as RawRow[]);
}

/**
 * A person's current or upcoming salary (employee_salary + its store split, migration 0144; readable only by
 * people the wage ladder lets see this person's pay) and the stores they are assigned to. Read-only.
 */
export function useEmployeeSalary(userId: string | null | undefined, today: string, enabled = true) {
  return useQuery({
    queryKey: ['employee-salary', userId ?? null, today],
    enabled: enabled && !!userId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const [current, locs] = await Promise.all([
        fetchCurrentSalary(userId as string, today),
        supabase.from('user_locations').select('location_id').eq('user_id', userId as string),
      ]);
      return {
        current,
        storeIds: ((locs?.data ?? []) as { location_id: string }[]).map((r) => r.location_id),
      };
    },
  });
}

/** How many of these people are on salary today or later (that the viewer may see). For the bulk deactivate prompt. */
export function useSalariedCount(userIds: string[], today: string, enabled = true) {
  return useQuery({
    queryKey: ['employee-salary-count', [...userIds].sort().join(','), today],
    enabled: enabled && userIds.length > 0,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data, error } = await employeeSalaryTable()
        .select('user_id, effective_from, effective_to')
        .in('user_id', userIds)
        .or(`effective_to.is.null,effective_to.gte.${today}`);
      if (error) return 0;
      const rows = (data ?? []) as { user_id: string; effective_from: string; effective_to: string | null }[];
      return new Set(rows.filter((r) => r.effective_to == null || r.effective_to >= r.effective_from).map((r) => r.user_id)).size;
    },
  });
}
