ALTER TABLE public.location_integrations
  ADD COLUMN IF NOT EXISTS rebuild_stage text,
  ADD COLUMN IF NOT EXISTS rebuild_error text,
  ADD COLUMN IF NOT EXISTS rebuild_completed_at timestamptz;
COMMENT ON COLUMN public.location_integrations.rebuild_stage IS 'Next unfinished stage of the post-backfill rebuild (goals → done). NULL = not started.';

CREATE OR REPLACE FUNCTION public._pos_backfill_open_task(_location_id uuid, _task_type text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.maintenance_queue q
     WHERE q.location_id = _location_id AND q.task_type IN (_task_type, 'rebuild_derived_sales')
       AND (q.status IN ('pending','processing','running')
            OR (q.status = 'error' AND coalesce(q.retry_count,0) < 3))
  )
$$;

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
    INSERT INTO public.maintenance_queue (task_type, location_id, status) VALUES ('rebuild_derived_sales', r.location_id, 'pending');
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
      INSERT INTO public.maintenance_queue (task_type, location_id, status) VALUES ('rebuild_derived_sales', li.location_id, 'pending');
      UPDATE public.location_integrations SET backfill_last_progress_at = now() WHERE id = li.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$$;

DROP FUNCTION IF EXISTS public.get_pos_backfill_progress(uuid);
CREATE OR REPLACE FUNCTION public.get_pos_backfill_progress(_location_id uuid)
RETURNS TABLE (integration_type text, card_state text, days_loaded integer, total_days integer, last_error text, job_open boolean, stage text, goals_ready boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r record;
  v_task text;
  v_open boolean;
  v_retrying boolean;
  v_err text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_location_access(auth.uid(), _location_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  FOR r IN
    SELECT li.integration_type AS itype, li.backfill_status, li.backfill_days_completed, li.backfill_error, li.rebuild_stage, li.rebuild_error
      FROM public.location_integrations li
     WHERE li.location_id = _location_id AND li.is_active = true
       AND li.integration_type IN ('qubeyond','clover','aloha','toast')
  LOOP
    IF r.itype = 'toast' THEN
      integration_type := 'toast';
      card_state := 'robot';
      SELECT count(DISTINCT sc.sale_date)::int INTO days_loaded FROM public.sales_cache sc
       WHERE sc.location_id = _location_id AND sc.sale_date >= current_date - 366 AND sc.sale_date < current_date;
      total_days := 366; last_error := NULL; job_open := false; stage := NULL; goals_ready := NULL;
      RETURN NEXT; CONTINUE;
    END IF;
    v_task := public._pos_backfill_task_type(r.itype);
    v_open := public._pos_backfill_open_task(_location_id, v_task);
    SELECT EXISTS (SELECT 1 FROM public.maintenance_queue q WHERE q.location_id = _location_id AND q.task_type IN (v_task, 'rebuild_derived_sales')
                     AND coalesce(q.retry_count,0) > 0 AND (q.status IN ('pending','processing','running') OR (q.status='error' AND q.retry_count < 3)))
      INTO v_retrying;
    integration_type := r.itype;
    total_days := 366;
    days_loaded := least(coalesce(r.backfill_days_completed, 0), 366);
    job_open := v_open;
    card_state := CASE
      WHEN v_open AND v_retrying THEN 'retrying'
      WHEN v_open THEN 'running'
      WHEN r.backfill_status = 'completed' THEN 'done'
      WHEN r.backfill_status = 'failed' THEN 'needs_attention'
      WHEN r.backfill_status IN ('in_progress','rebuilding') THEN 'running'
      ELSE 'not_started' END;
    stage := CASE
      WHEN r.backfill_status = 'completed' THEN 'done'
      WHEN coalesce(r.backfill_days_completed,0) < 366 OR r.rebuild_stage IS NULL THEN 'sales'
      ELSE r.rebuild_stage END;
    goals_ready := stage = 'done';
    v_err := coalesce(r.rebuild_error, r.backfill_error);
    IF v_err IS NOT NULL AND (length(v_err) > 140 OR v_err ~ '[{}<>]' OR v_err ~* '(token|secret|password|bearer|http)') THEN
      v_err := 'The POS did not send sales for some days. Press Re-run to try again.';
    END IF;
    last_error := CASE WHEN card_state IN ('needs_attention','retrying') THEN v_err ELSE NULL END;
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_pos_backfill_progress(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pos_backfill_progress(uuid) TO authenticated;