-- 0150_role_rank_highest_role_readers  (Ryan, Dec 14, 2026 — one role per person, part 1 of 3)
-- Idempotent. Safe to run BEFORE or AFTER the cleanup (0151): for people with ONE role row nothing changes.
--   1. public.app_role_rank(app_role): THE one role ranking (lower = higher role). Same order get_user_role used:
--      super_admin > brand_admin > org_admin > admin > manager = general_manager > shift_manager >
--      shift_manager_in_training > scheduling_manager > team_member. Only addition: fbc ranks between brand_admin
--      and org_admin (get_user_role had no fbc line, so fbc sorted last; 0 fbc rows live on Dec 14, 2026).
--      Ties (manager / general_manager) break on the role name so every run picks the same row.
--   2. get_user_role now orders by app_role_rank (same answer for every live role; one ranking to maintain).
--   3. punch_clock_get_role and is_task_assignee use get_user_role (HIGHEST role) instead of
--      "LIMIT 1 with no ORDER BY" (whichever row Postgres returned first).
-- Grants are unchanged (CREATE OR REPLACE keeps them). No table, policy or data change.

CREATE OR REPLACE FUNCTION public.app_role_rank(_role public.app_role)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE _role::text
    WHEN 'super_admin' THEN 0
    WHEN 'brand_admin' THEN 1
    WHEN 'fbc' THEN 2
    WHEN 'org_admin' THEN 3
    WHEN 'admin' THEN 4
    WHEN 'manager' THEN 5
    WHEN 'general_manager' THEN 5
    WHEN 'shift_manager' THEN 6
    WHEN 'shift_manager_in_training' THEN 7
    WHEN 'scheduling_manager' THEN 8
    WHEN 'team_member' THEN 9
    ELSE 99
  END
$function$;

CREATE OR REPLACE FUNCTION public.get_user_role(_user_id uuid)
RETURNS app_role
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT role
  FROM public.user_roles
  WHERE user_id = _user_id
  ORDER BY public.app_role_rank(role), role::text
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.punch_clock_get_role(_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(public.get_user_role(_user_id)::text, 'team_member');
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
        OR ta.role = public.get_user_role(_user_id)
      )
  )
$function$;

REVOKE ALL ON FUNCTION public.app_role_rank(public.app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_role_rank(public.app_role) TO authenticated, service_role;
