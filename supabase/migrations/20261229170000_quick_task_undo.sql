-- Quick Tasks undo (Jordan, 12/29/2026 8:12 AM PT: "They can all get undo").
-- While a Quick Task, daily event task, or catering order is still crossed out on today's Dash,
-- tapping it again undoes the completion.
-- Allowed: the person who completed it, or shift manager and above, and only with access to the
-- item's own store. Only for today in that store's own time zone, so history stays put.
-- One SECURITY DEFINER function does the undo and returns true only when a row really changed,
-- so the app never shows success when the database changed nothing.
-- Undo file: SHARED_WORKSPACE/undo/quick_task_undo.down.sql

CREATE OR REPLACE FUNCTION public.undo_dash_quick_task(_kind text, _id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  uid uuid := auth.uid();
  loc uuid;
  done_by uuid;
  done_at timestamptz;
  tz text;
  today date;
  changed integer := 0;
BEGIN
  IF uid IS NULL OR _id IS NULL OR _kind IS NULL THEN
    RETURN false;
  END IF;

  IF _kind = 'event' THEN
    SELECT se.location_id INTO loc FROM public.schedule_events se WHERE se.id = _id;
    IF loc IS NULL THEN RETURN false; END IF;
    SELECT COALESCE((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = loc LIMIT 1), 'America/Los_Angeles') INTO tz;
    today := (now() AT TIME ZONE tz)::date;
    SELECT c.completed_by INTO done_by
      FROM public.event_task_completions c
     WHERE c.event_id = _id AND c.completed_date = today
     FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF NOT (public.has_location_access(uid, loc)
            AND (done_by = uid OR public.has_role_or_higher(uid, 'shift_manager'))) THEN
      RETURN false;
    END IF;
    DELETE FROM public.event_task_completions c
     WHERE c.event_id = _id AND c.completed_date = today;
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed > 0;

  ELSIF _kind = 'task' THEN
    SELECT t.location_id, t.completed_by, t.completed_at INTO loc, done_by, done_at
      FROM public.temporary_tasks t
     WHERE t.id = _id
       AND t.completed_at IS NOT NULL
       AND t.write_up_id IS NULL      -- corrective actions close only by signature (RC-121)
       AND t.schedule_id IS NULL      -- schedule approval tasks close on their own
       AND t.audit_id IS NULL         -- audit corrections are recorded on completion
       AND coalesce(t.task_style, 'standard') <> 'alarm'
     FOR UPDATE;
    IF NOT FOUND OR loc IS NULL THEN RETURN false; END IF;
    SELECT COALESCE((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = loc LIMIT 1), 'America/Los_Angeles') INTO tz;
    today := (now() AT TIME ZONE tz)::date;
    IF (done_at AT TIME ZONE tz)::date <> today THEN RETURN false; END IF;
    IF NOT (public.has_location_access(uid, loc)
            AND (done_by = uid OR public.has_role_or_higher(uid, 'shift_manager'))) THEN
      RETURN false;
    END IF;
    -- Completing a quick task sets is_active = false, which hides it; undo puts it back.
    UPDATE public.temporary_tasks t
       SET completed_at = NULL, completed_by = NULL, is_active = true
     WHERE t.id = _id AND t.completed_at IS NOT NULL;
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed > 0;

  ELSIF _kind = 'catering' THEN
    SELECT o.location_id, o.completed_by INTO loc, done_by
      FROM public.catering_orders o
     WHERE o.id = _id AND o.status = 'completed'
     FOR UPDATE;
    IF NOT FOUND OR loc IS NULL THEN RETURN false; END IF;
    SELECT COALESCE((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = loc LIMIT 1), 'America/Los_Angeles') INTO tz;
    today := (now() AT TIME ZONE tz)::date;
    -- The Dash lists catering orders whose pickup is today (store time).
    IF NOT EXISTS (SELECT 1 FROM public.catering_orders o WHERE o.id = _id AND o.pickup_date = today) THEN
      RETURN false;
    END IF;
    IF NOT (public.has_location_access(uid, loc)
            AND (done_by = uid OR public.has_role_or_higher(uid, 'shift_manager'))) THEN
      RETURN false;
    END IF;
    UPDATE public.catering_orders o
       SET status = 'pending', completed_at = NULL, completed_by = NULL
     WHERE o.id = _id AND o.status = 'completed';
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed > 0;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.undo_dash_quick_task(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.undo_dash_quick_task(text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.undo_dash_quick_task(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_dash_quick_task(text, uuid) TO service_role;
