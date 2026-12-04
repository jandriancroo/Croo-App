CREATE OR REPLACE FUNCTION public._pos_backfill_start(_integration_id uuid, _resume boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.location_integrations%ROWTYPE;
  v_task text;
  v_tz text;
  v_yesterday date;
  v_target date;
  v_fresh boolean;
BEGIN
  SELECT * INTO r FROM public.location_integrations WHERE id = _integration_id;
  IF NOT FOUND THEN RETURN; END IF;
  v_task := public._pos_backfill_task_type(r.integration_type);
  IF v_task IS NULL OR public._pos_backfill_open_task(r.location_id, v_task) THEN RETURN; END IF;

  -- Sales year already loaded but the derived rebuild didn't finish: resume the rebuild only.
  IF _resume AND r.backfill_anchor_date IS NOT NULL AND r.backfill_resume_date IS NULL
     AND coalesce(r.backfill_days_completed,0) >= 366 AND r.backfill_status IN ('rebuilding','failed')
     AND coalesce(r.rebuild_stage,'goals') <> 'done' THEN
    UPDATE public.location_integrations SET backfill_status = 'rebuilding', rebuild_error = NULL,
      backfill_error = NULL, rebuild_stage = coalesce(rebuild_stage, 'goals'), backfill_last_progress_at = now()
    WHERE id = r.id;
    INSERT INTO public.maintenance_queue (task_type, location_id, target_date, status)
    VALUES ('rebuild_derived_sales', r.location_id,
      coalesce(r.backfill_anchor_date, (now() AT TIME ZONE coalesce((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = r.location_id), 'America/Los_Angeles'))::date),
      'pending');
    RETURN;
  END IF;

  SELECT ls.timezone INTO v_tz FROM public.location_settings ls WHERE ls.location_id = r.location_id;
  v_yesterday := (now() AT TIME ZONE coalesce(v_tz, 'America/Los_Angeles'))::date - 1;

  v_fresh := NOT _resume OR r.backfill_anchor_date IS NULL OR r.backfill_resume_date IS NULL
             OR r.backfill_status = 'completed';
  v_target := CASE WHEN v_fresh THEN v_yesterday ELSE r.backfill_resume_date END;

  UPDATE public.location_integrations SET
    backfill_status = 'in_progress',
    backfill_error = NULL,
    backfill_completed_at = NULL,
    backfill_anchor_date = CASE WHEN v_fresh THEN v_yesterday ELSE backfill_anchor_date END,
    backfill_resume_date = v_target,
    backfill_days_completed = CASE WHEN v_fresh THEN 0 ELSE backfill_days_completed END,
    backfill_started_at = CASE WHEN v_fresh THEN now() ELSE coalesce(backfill_started_at, now()) END,
    backfill_last_progress_at = now(),
    rebuild_stage = CASE WHEN v_fresh THEN NULL ELSE rebuild_stage END,
    rebuild_error = NULL,
    rebuild_completed_at = CASE WHEN v_fresh THEN NULL ELSE rebuild_completed_at END
  WHERE id = r.id;

  INSERT INTO public.maintenance_queue (task_type, location_id, target_date, status)
  VALUES (v_task, r.location_id, v_target, 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.sweep_pos_sales_backfills()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  q record;
  li record;
  n integer := 0;
BEGIN
  FOR q IN
    SELECT * FROM public.maintenance_queue
     WHERE task_type IN ('backfill_sales','backfill_clover_sales','backfill_aloha_sales')
       AND status IN ('processing','running')
       AND coalesce(started_at, created_at) < now() - interval '15 minutes'
  LOOP
    IF coalesce(q.retry_count,0) + 1 >= 3 THEN
      UPDATE public.maintenance_queue SET status = 'error', retry_count = coalesce(retry_count,0) + 1,
             error_message = 'Stopped responding (timed out)', started_at = NULL WHERE id = q.id;
      UPDATE public.location_integrations SET backfill_status = 'failed',
             backfill_error = 'The POS took too long to answer several times. Press Re-run to continue.'
       WHERE location_id = q.location_id AND backfill_anchor_date IS NOT NULL
         AND public._pos_backfill_task_type(integration_type) = q.task_type;
    ELSE
      UPDATE public.maintenance_queue SET status = 'pending', retry_count = coalesce(retry_count,0) + 1,
             error_message = 'Stopped responding (timed out)', started_at = NULL,
             not_before = now() + interval '2 minutes' WHERE id = q.id;
    END IF;
    n := n + 1;
  END LOOP;

  FOR li IN
    SELECT * FROM public.location_integrations
     WHERE is_active = true AND backfill_anchor_date IS NOT NULL AND backfill_resume_date IS NOT NULL
       AND backfill_status = 'in_progress' AND coalesce(backfill_days_completed,0) < 366
       AND public._pos_backfill_task_type(integration_type) IS NOT NULL
       AND coalesce(backfill_last_progress_at, backfill_started_at, now()) < now() - interval '15 minutes'
  LOOP
    IF NOT public._pos_backfill_open_task(li.location_id, public._pos_backfill_task_type(li.integration_type)) THEN
      INSERT INTO public.maintenance_queue (task_type, location_id, target_date, status)
      VALUES (public._pos_backfill_task_type(li.integration_type), li.location_id, li.backfill_resume_date, 'pending');
      UPDATE public.location_integrations SET backfill_last_progress_at = now() WHERE id = li.id;
      n := n + 1;
    END IF;
  END LOOP;

  -- (c) post-backfill rebuild stuck in processing ~15 min
  FOR q IN
    SELECT * FROM public.maintenance_queue
     WHERE task_type = 'rebuild_derived_sales' AND status IN ('processing','running')
       AND coalesce(started_at, created_at) < now() - interval '15 minutes'
  LOOP
    IF coalesce(q.retry_count,0) + 1 >= 3 THEN
      UPDATE public.maintenance_queue SET status = 'error', retry_count = coalesce(retry_count,0) + 1,
             error_message = 'Stopped responding (timed out)', started_at = NULL WHERE id = q.id;
      UPDATE public.location_integrations SET backfill_status = 'failed',
             rebuild_error = 'Sales loaded, but goals could not be rebuilt. Press Re-run to try again.'
       WHERE location_id = q.location_id AND backfill_status = 'rebuilding';
    ELSE
      UPDATE public.maintenance_queue SET status = 'pending', retry_count = coalesce(retry_count,0) + 1,
             error_message = 'Stopped responding (timed out)', started_at = NULL,
             not_before = now() + interval '2 minutes' WHERE id = q.id;
    END IF;
    n := n + 1;
  END LOOP;

  -- (d) sales year done but rebuild has no job: queue it again
  FOR li IN
    SELECT * FROM public.location_integrations
     WHERE is_active = true AND backfill_anchor_date IS NOT NULL AND backfill_status = 'rebuilding'
       AND public._pos_backfill_task_type(integration_type) IS NOT NULL
       AND coalesce(backfill_last_progress_at, now()) < now() - interval '15 minutes'
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.maintenance_queue x WHERE x.location_id = li.location_id
                    AND x.task_type = 'rebuild_derived_sales'
                    AND (x.status IN ('pending','processing','running') OR (x.status = 'error' AND coalesce(x.retry_count,0) < 3))) THEN
      INSERT INTO public.maintenance_queue (task_type, location_id, target_date, status)
      VALUES ('rebuild_derived_sales', li.location_id,
        coalesce(li.backfill_anchor_date, (now() AT TIME ZONE coalesce((SELECT ls.timezone FROM public.location_settings ls WHERE ls.location_id = li.location_id), 'America/Los_Angeles'))::date),
        'pending');
      UPDATE public.location_integrations SET backfill_last_progress_at = now() WHERE id = li.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$$;