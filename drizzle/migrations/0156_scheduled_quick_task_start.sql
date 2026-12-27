-- lovable-cron-fallback-reviewed: approved one-minute scheduled quick-task dispatcher; 1440 runs/day
-- Scheduled start for standard quick tasks (Krissy Christian request, 12/27/2026; Tech Master List section 6 #10).
-- Adds an optional starts_at. NULL = current immediate behavior (existing rows unchanged).
-- Before starts_at: staff (and punch devices) cannot read the task; managers who manage tasks can.
-- At starts_at: a server job queues the existing "New Task Assigned" alert exactly once via alert_queue.
-- Visibility duration for scheduled tasks is measured from starts_at (visibility_hours stored so edits keep it).

ALTER TABLE public.temporary_tasks
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS visibility_hours integer,
  ADD COLUMN IF NOT EXISTS start_alert_queued_at timestamptz,
  ADD COLUMN IF NOT EXISTS start_alert_pending boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.temporary_tasks.starts_at IS 'Optional scheduled start (absolute time; the app converts the store local date/time). NULL = visible and alerted immediately, as before.';
COMMENT ON COLUMN public.temporary_tasks.visibility_hours IS 'Chosen Visibility Duration in hours for a scheduled task; NULL = Until Complete. Used to recompute expires_at if the start changes.';
COMMENT ON COLUMN public.temporary_tasks.start_alert_queued_at IS 'Set when the server queued the start alert for a scheduled task. Ensures exactly one alert.';
COMMENT ON COLUMN public.temporary_tasks.start_alert_pending IS 'True while a task created with a scheduled start still owes its server start alert. False for every existing and immediate task.';

-- Only scheduled rows are indexed; the dispatcher scans this small partial index.
CREATE INDEX IF NOT EXISTS idx_temporary_tasks_scheduled_start
  ON public.temporary_tasks (starts_at)
  WHERE start_alert_pending;

-- Guard: only standard quick tasks, no past starts, duration counted from the start.
CREATE OR REPLACE FUNCTION public.temporary_tasks_scheduled_start_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user IN ('authenticated', 'anon') THEN
    NEW.start_alert_pending := OLD.start_alert_pending;
    NEW.start_alert_queued_at := OLD.start_alert_queued_at;
  END IF;

  IF NEW.starts_at IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.starts_at IS NOT NULL AND OLD.start_alert_queued_at IS NULL THEN
      -- Manager cleared a pending schedule: release it now; the dispatcher sends its one alert.
      -- Visibility Duration restarts from now.
      NEW.expires_at := CASE WHEN NEW.visibility_hours IS NULL THEN NULL
                             ELSE now() + make_interval(hours => NEW.visibility_hours) END;
    END IF;
    RETURN NEW;
  END IF;

  IF coalesce(NEW.task_style, 'standard') <> 'standard'
     OR coalesce(NEW.is_recurring, false)
     OR coalesce(NEW.is_qr_triggered, false)
     OR NEW.write_up_id IS NOT NULL OR NEW.audit_id IS NOT NULL OR NEW.schedule_id IS NOT NULL THEN
    RAISE EXCEPTION 'Only standard quick tasks can have a start date and time.' USING ERRCODE = '22023';
  END IF;

  IF NEW.visibility_hours IS NOT NULL AND NEW.visibility_hours <= 0 THEN
    RAISE EXCEPTION 'Visibility Duration must be positive.' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.starts_at <= now() THEN
      RAISE EXCEPTION 'Choose a start date and time in the future.' USING ERRCODE = '22023';
    END IF;
    NEW.start_alert_queued_at := NULL;
    NEW.start_alert_pending := true;
    NEW.expires_at := CASE WHEN NEW.visibility_hours IS NULL THEN NULL
                           ELSE NEW.starts_at + make_interval(hours => NEW.visibility_hours) END;
  ELSE
    IF NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
      IF OLD.starts_at IS NULL THEN
        RAISE EXCEPTION 'Only tasks created with a scheduled start can be rescheduled.' USING ERRCODE = '22023';
      END IF;
      IF OLD.start_alert_queued_at IS NOT NULL OR (OLD.starts_at IS NOT NULL AND OLD.starts_at <= now()) THEN
        RAISE EXCEPTION 'This task has already started, so its start time can no longer be changed.' USING ERRCODE = '22023';
      END IF;
      IF NEW.starts_at <= now() THEN
        RAISE EXCEPTION 'Choose a start date and time in the future.' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.visibility_hours IS DISTINCT FROM OLD.visibility_hours THEN
      IF OLD.start_alert_queued_at IS NULL AND NEW.starts_at > now() THEN
        NEW.expires_at := CASE WHEN NEW.visibility_hours IS NULL THEN NULL
                               ELSE NEW.starts_at + make_interval(hours => NEW.visibility_hours) END;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS temporary_tasks_scheduled_start_guard ON public.temporary_tasks;
CREATE TRIGGER temporary_tasks_scheduled_start_guard
  BEFORE INSERT OR UPDATE ON public.temporary_tasks
  FOR EACH ROW EXECUTE FUNCTION public.temporary_tasks_scheduled_start_guard();

-- Who may see a task that has not started yet: the same people who can manage tasks
-- (create/delete policies: admin or manager via has_role, with access to the store).
CREATE OR REPLACE FUNCTION public._can_manage_location_tasks(_user_id uuid, _location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND public.has_location_access(_user_id, _location_id)
     AND (public.has_role(_user_id, 'admin'::app_role) OR public.has_role(_user_id, 'manager'::app_role));
$$;
REVOKE ALL ON FUNCTION public._can_manage_location_tasks(uuid, uuid) FROM PUBLIC;
-- anon keeps EXECUTE: the signed-out QR task read evaluates this policy, and anon has no uid so it returns false.
GRANT EXECUTE ON FUNCTION public._can_manage_location_tasks(uuid, uuid) TO anon;
GRANT EXECUTE ON FUNCTION public._can_manage_location_tasks(uuid, uuid) TO authenticated, service_role;

-- RESTRICTIVE policies AND with the existing permissive ones, so every current rule still applies.
DROP POLICY IF EXISTS "Scheduled tasks hidden until start" ON public.temporary_tasks;
CREATE POLICY "Scheduled tasks hidden until start" ON public.temporary_tasks
  AS RESTRICTIVE FOR SELECT TO public
  USING (
    starts_at IS NULL OR starts_at <= now()
    OR public._can_manage_location_tasks((SELECT auth.uid()), location_id)
  );

DROP POLICY IF EXISTS "Scheduled tasks not editable by staff before start" ON public.temporary_tasks;
CREATE POLICY "Scheduled tasks not editable by staff before start" ON public.temporary_tasks
  AS RESTRICTIVE FOR UPDATE TO public
  USING (
    starts_at IS NULL OR starts_at <= now()
    OR public._can_manage_location_tasks((SELECT auth.uid()), location_id)
  );

-- Server dispatcher: runs every minute. Queues one alert per due scheduled task.
CREATE OR REPLACE FUNCTION public.dispatch_scheduled_quick_tasks()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rec record;
  v_users uuid[];
  v_count integer := 0;
BEGIN
  FOR rec IN
    SELECT t.id, t.title, t.location_id, t.created_by
    FROM public.temporary_tasks t
    WHERE t.start_alert_pending
      AND (t.starts_at IS NULL OR t.starts_at <= now())
      AND t.is_active = true
      AND t.completed_at IS NULL
    ORDER BY t.starts_at NULLS FIRST
    LIMIT 200
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Claim the row first so overlapping runs cannot queue twice.
    UPDATE public.temporary_tasks SET start_alert_queued_at = now(), start_alert_pending = false
    WHERE id = rec.id AND start_alert_pending;
    IF NOT FOUND THEN CONTINUE; END IF;

    -- Same audience as the app's immediate alert: assigned people plus people at this
    -- store with an assigned role, minus the creator (the push sender drops the sender).
    SELECT array_agg(DISTINCT u.uid) INTO v_users
    FROM (
      SELECT a.user_id AS uid
      FROM public.temporary_task_assignments a
      WHERE a.task_id = rec.id AND a.user_id IS NOT NULL
      UNION
      SELECT ur.user_id
      FROM public.temporary_task_assignments a
      JOIN public.user_roles ur ON ur.role = a.role
      JOIN public.user_locations ul ON ul.user_id = ur.user_id AND ul.location_id = rec.location_id
      WHERE a.task_id = rec.id AND a.role IS NOT NULL
    ) u
    WHERE u.uid IS DISTINCT FROM rec.created_by;

    IF v_users IS NOT NULL AND array_length(v_users, 1) > 0 THEN
      INSERT INTO public.alert_queue (alert_type, dedup_key, location_id, payload)
      VALUES (
        'task_assigned',
        'scheduled_quick_task:' || rec.id,
        rec.location_id,
        jsonb_build_object(
          'user_ids', to_jsonb(v_users),
          'title', '📋 New Task Assigned',
          'body', rec.title,
          'notification_type', 'task_assigned',
          'data', jsonb_build_object('type', 'task_assigned', 'task_id', rec.id)
        )
      )
      ON CONFLICT (dedup_key) DO NOTHING;
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.dispatch_scheduled_quick_tasks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_scheduled_quick_tasks() TO service_role;

-- A deleted task must not alert: drop its queued-but-unsent start alert.
CREATE OR REPLACE FUNCTION public.temporary_tasks_drop_scheduled_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.start_alert_pending OR OLD.start_alert_queued_at IS NOT NULL THEN
    DELETE FROM public.alert_queue
    WHERE dedup_key = 'scheduled_quick_task:' || OLD.id AND push_sent = false;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS temporary_tasks_drop_scheduled_alert ON public.temporary_tasks;
CREATE TRIGGER temporary_tasks_drop_scheduled_alert
  AFTER DELETE ON public.temporary_tasks
  FOR EACH ROW EXECUTE FUNCTION public.temporary_tasks_drop_scheduled_alert();

-- Nudges and Theo's open-task list use this SECURITY DEFINER status function, which bypasses RLS.
-- Hide tasks that have not started yet. Return shape unchanged.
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
  WHERE t.location_id = _location_id AND (_task_id IS NULL OR t.id = _task_id)
    AND (t.starts_at IS NULL OR t.starts_at <= now());
END $function$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-scheduled-quick-tasks') THEN
      PERFORM cron.unschedule('dispatch-scheduled-quick-tasks');
    END IF;
    PERFORM cron.schedule('dispatch-scheduled-quick-tasks', '* * * * *', 'SELECT public.dispatch_scheduled_quick_tasks();');
  END IF;
END $$;
