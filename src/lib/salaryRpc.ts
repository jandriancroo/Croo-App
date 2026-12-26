import { supabase } from '@/integrations/supabase/client';

/**
 * Salary objects from migration 0144 are not in the generated Supabase types until Lovable regenerates
 * them after the migration is applied. These two loose wrappers keep that cast in one place.
 */
type RpcResult = { data: unknown; error: { message: string } | null };
type LooseQuery = PromiseLike<RpcResult> & {
  select: (cols: string) => LooseQuery;
  eq: (col: string, v: unknown) => LooseQuery;
  in: (col: string, v: unknown[]) => LooseQuery;
  or: (filter: string) => LooseQuery;
  order: (col: string, opts?: { ascending?: boolean }) => LooseQuery;
};

export type SalaryRpc = 'get_salary_labor' | 'save_employee_salary' | 'end_employee_salary' | 'salary_start_bounds';

export function salaryRpc(fn: SalaryRpc, args: Record<string, unknown>): Promise<RpcResult> {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<RpcResult>)(fn, args);
}

export function employeeSalaryTable(): LooseQuery {
  return (supabase.from as unknown as (t: string) => LooseQuery)('employee_salary');
}
