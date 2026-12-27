-- Follow-up to 20261227170000_scheduled_quick_task_start.sql (Andy security review, 12/27/2026).
-- 1) Only managers at the task's store can set or change starts_at. The existing UPDATE policy lets
--    assigned employees update their tasks, and after the start the restrictive policy no longer
--    blocks them, so an assignee could clear or move starts_at. The guard trigger now refuses any
--    starts_at change from a signed-in user who is not a task manager at that store.
-- 2) Scheduled start alerts go only to directly assigned people who still have access to the store.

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

  -- UPDATE only: INSERT is already limited to task managers at the store by the INSERT policy,
  -- and OLD is empty on INSERT.
  IF TG_OP = 'UPDATE' AND NEW.starts_at IS DISTINCT FROM OLD.starts_at
     AND current_user IN ('authenticated', 'anon')
     AND NOT public._can_manage_location_tasks(auth.uid(), OLD.location_id) THEN
    RAISE EXCEPTION 'Only managers at this store can set or change the start date and time.' USING ERRCODE = '42501';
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
    UPDATE public.temporary_tasks SET start_alert_queued_at = now(), start_alert_pending = false
    WHERE id = rec.id AND start_alert_pending;
    IF NOT FOUND THEN CONTINUE; END IF;

    -- Assigned people plus people at this store with an assigned role, minus the creator.
    -- Directly assigned people must still have access to this store.
    SELECT array_agg(DISTINCT u.uid) INTO v_users
    FROM (
      SELECT a.user_id AS uid
      FROM public.temporary_task_assignments a
      WHERE a.task_id = rec.id AND a.user_id IS NOT NULL
        AND public.has_location_access(a.user_id, rec.location_id)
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
