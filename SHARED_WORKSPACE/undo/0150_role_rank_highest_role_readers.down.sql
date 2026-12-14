-- UNDO 0150_role_rank_highest_role_readers: restores the exact live definitions from Dec 14, 2026 (before 0150).
-- Run AFTER undoing 0152 / 0151 if those were applied (order: 0152 -> 0151 -> 0150).
CREATE OR REPLACE FUNCTION public.get_user_role(_user_id uuid)
 RETURNS app_role
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT role
  FROM public.user_roles
  WHERE user_id = _user_id
  ORDER BY
    CASE role
      WHEN 'super_admin' THEN 0
      WHEN 'brand_admin' THEN 1
      WHEN 'org_admin' THEN 2
      WHEN 'admin' THEN 3
      WHEN 'manager' THEN 4
      WHEN 'general_manager' THEN 4
      WHEN 'shift_manager' THEN 5
      WHEN 'shift_manager_in_training' THEN 6
      WHEN 'scheduling_manager' THEN 7
      WHEN 'team_member' THEN 8
    END
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.punch_clock_get_role(_user_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT ur.role::text FROM public.user_roles ur WHERE ur.user_id = _user_id LIMIT 1), 'team_member');
$function$;

CREATE OR REPLACE FUNCTION public.is_task_assignee(_task_id uuid, _user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.temporary_task_assignments ta
    WHERE ta.task_id = _task_id
      AND (
        ta.user_id = _user_id
        OR ta.role = (SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = _user_id LIMIT 1)
      )
  )
$function$;

-- 0151 (backup / cleanup) also uses app_role_rank; it only runs once, so dropping is safe after the lines above.
DROP FUNCTION IF EXISTS public.app_role_rank(public.app_role);
