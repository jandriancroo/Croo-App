-- Undo for supabase/migrations/20261227170000_scheduled_quick_task_start.sql
-- Removes scheduled-start support. Any still-pending scheduled task becomes visible immediately
-- (its start alert will not be sent). Existing immediate tasks are unaffected.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
   IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-scheduled-quick-tasks') THEN
    PERFORM cron.unschedule('dispatch-scheduled-quick-tasks');
   END IF;
  END IF;
END $$;

DROP TRIGGER IF EXISTS temporary_tasks_drop_scheduled_alert ON public.temporary_tasks;
DROP FUNCTION IF EXISTS public.temporary_tasks_drop_scheduled_alert();
DROP TRIGGER IF EXISTS temporary_tasks_scheduled_start_guard ON public.temporary_tasks;
DROP FUNCTION IF EXISTS public.temporary_tasks_scheduled_start_guard();
DROP FUNCTION IF EXISTS public.dispatch_scheduled_quick_tasks();

DROP POLICY IF EXISTS "Scheduled tasks hidden until start" ON public.temporary_tasks;
DROP POLICY IF EXISTS "Scheduled tasks not editable by staff before start" ON public.temporary_tasks;
DROP FUNCTION IF EXISTS public._can_manage_location_tasks(uuid, uuid);

DROP INDEX IF EXISTS public.idx_temporary_tasks_scheduled_start;

-- Restore the previous task_nudge_status (without the starts_at filter) BEFORE dropping the column.
CREATE OR REPLACE FUNCTION public.task_nudge_status(_location_id uuid, _task_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(task_id uuid, title text, task_style text, is_active boolean, show_on_dashboard boolean, completed_at timestamp with time zone, expires_at timestamp with time zone, last_triggered_at timestamp with time zone, alarm_done_this_interval boolean, write_up_id uuid, icon_name text, subtasks_total integer, subtasks_done integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE tz text;
BEGIN
  SELECT COALESCE((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = _location_id LIMIT 1), 'America/Los_Angeles') INTO tz;
  RETURN QUERY
  SELECT t.id, t.title, t.task_style, t.is_active, t.show_on_dashboard, t.completed_at, t.expires_at, t.last_triggered_at,
    (t.last_triggered_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.alarm_task_completions a WHERE a.task_id = t.id
        AND a.interval_key = to_char(t.last_triggered_at AT TIME ZONE tz, 'YYYY-MM-DD') || '_' || to_char(t.last_triggered_at AT TIME ZONE tz, 'HH24MI'))),
    t.write_up_id, t.icon_name,
    (SELECT count(*)::int FROM public.temporary_task_subtasks s WHERE s.task_id = t.id),
    (SELECT count(*)::int FROM public.temporary_task_subtasks s WHERE s.task_id = t.id AND s.completed_at IS NOT NULL)
  FROM public.temporary_tasks t
  WHERE t.location_id = _location_id AND (_task_id IS NULL OR t.id = _task_id);
END $function$;

ALTER TABLE public.temporary_tasks
  DROP COLUMN IF EXISTS starts_at,
  DROP COLUMN IF EXISTS visibility_hours,
  DROP COLUMN IF EXISTS start_alert_queued_at,
  DROP COLUMN IF EXISTS start_alert_pending;
