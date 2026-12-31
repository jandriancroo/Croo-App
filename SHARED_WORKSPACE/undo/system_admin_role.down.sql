-- Undo 20261229070000_system_admin_role.sql. Re-runnable.
DROP FUNCTION IF EXISTS public.list_system_admins();
DROP FUNCTION IF EXISTS public.get_store_matrix();
DROP FUNCTION IF EXISTS public.get_system_overview(integer);

-- Knowledge Base editors back to super admin + kb_editors
CREATE OR REPLACE FUNCTION public.is_kb_editor()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_super_admin(auth.uid())
    OR EXISTS (SELECT 1 FROM public.kb_editors e WHERE e.user_id = auth.uid() AND e.enabled)
  )
$function$;

-- Theo usage back to super admin only (gate only; body unchanged)
DO $$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('public.get_theo_usage(date,date)'::regprocedure) INTO def;
  IF def LIKE '%is_system_admin%' THEN
    def := replace(def, 'IF NOT public.is_system_admin(auth.uid()) THEN', 'IF NOT public.has_role(auth.uid(), ''super_admin'') THEN');
    def := replace(def, '''System admins only''', '''Super admins only''');
    EXECUTE def;
  END IF;
EXCEPTION WHEN undefined_function THEN NULL;
END $$;

DROP FUNCTION IF EXISTS public.am_system_admin();
DROP FUNCTION IF EXISTS public.is_system_admin(uuid);
DROP TABLE IF EXISTS public.system_admins;
