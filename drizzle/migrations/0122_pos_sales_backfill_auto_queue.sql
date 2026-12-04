ALTER TABLE public.location_integrations
  ADD COLUMN IF NOT EXISTS backfill_anchor_date date,
  ADD COLUMN IF NOT EXISTS backfill_resume_date date,
  ADD COLUMN IF NOT EXISTS backfill_last_progress_at timestamptz;
COMMENT ON COLUMN public.location_integrations.backfill_anchor_date IS 'Newest day of the queued POS sales year load (store-local yesterday when it started). NULL = not managed by the queued year load.';
COMMENT ON COLUMN public.location_integrations.backfill_resume_date IS 'Next batch end date for the queued POS sales year load (resume cursor).';

ALTER TABLE public.maintenance_queue ADD COLUMN IF NOT EXISTS not_before timestamptz;
COMMENT ON COLUMN public.maintenance_queue.not_before IS 'Retry backoff: the processor skips the task until this time.';

-- Signed-in users never write the queue directly.
REVOKE INSERT, UPDATE, DELETE ON public.maintenance_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.maintenance_queue TO service_role;

CREATE OR REPLACE FUNCTION public._pos_backfill_task_type(_integration_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE _integration_type
    WHEN 'qubeyond' THEN 'backfill_sales'
    WHEN 'clover' THEN 'backfill_clover_sales'
    WHEN 'aloha' THEN 'backfill_aloha_sales'
    ELSE NULL END
$$;

CREATE OR REPLACE FUNCTION public._pos_backfill_open_task(_location_id uuid, _task_type text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.maintenance_queue q
     WHERE q.location_id = _location_id AND q.task_type = _task_type
       AND (q.status IN ('pending','processing','running')
            OR (q.status = 'error' AND coalesce(q.retry_count,0) < 3))
  )
$$;

-- Starts (fresh) or resumes the year load and queues one batch. Internal only.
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
    backfill_last_progress_at = now()
  WHERE id = r.id;

  INSERT INTO public.maintenance_queue (task_type, location_id, target_date, status)
  VALUES (v_task, r.location_id, v_target, 'pending');
END;
$$;
REVOKE EXECUTE ON FUNCTION public._pos_backfill_start(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._pos_backfill_open_task(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._pos_backfill_start(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public._pos_backfill_open_task(uuid, text) TO service_role;

-- Trigger: queue the year when a sales POS becomes active (insert or switched on).
CREATE OR REPLACE FUNCTION public.auto_queue_sales_backfill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF public._pos_backfill_task_type(NEW.integration_type) IS NULL OR NEW.is_active IS NOT TRUE THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT'
     OR OLD.is_active IS DISTINCT FROM true
     OR OLD.integration_type IS DISTINCT FROM NEW.integration_type THEN
    PERFORM public._pos_backfill_start(NEW.id, true);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.auto_queue_sales_backfill() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_auto_queue_sales_backfill ON public.location_integrations;
CREATE TRIGGER trg_auto_queue_sales_backfill
  AFTER INSERT OR UPDATE OF is_active, integration_type ON public.location_integrations
  FOR EACH ROW EXECUTE FUNCTION public.auto_queue_sales_backfill();

-- Re-run / resume button.
CREATE OR REPLACE FUNCTION public.request_pos_sales_backfill(_location_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_type text;
BEGIN
  IF v_uid IS NULL OR _location_id IS NULL
     OR NOT public.has_role_or_higher(v_uid, 'manager')
     OR NOT public.has_location_access(v_uid, _location_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT id, integration_type INTO v_id, v_type
    FROM public.location_integrations
   WHERE location_id = _location_id AND is_active = true
     AND integration_type IN ('qubeyond','clover','aloha')
   ORDER BY updated_at DESC NULLS LAST LIMIT 1;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No sales POS is connected for this store' USING ERRCODE = 'P0001';
  END IF;
  IF public._pos_backfill_open_task(_location_id, public._pos_backfill_task_type(v_type)) THEN
    RAISE EXCEPTION 'A sales history load is already running for this store' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._pos_backfill_start(v_id, true);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.request_pos_sales_backfill(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_pos_sales_backfill(uuid) TO authenticated;

-- Plain progress for the POS card, scoped to the caller's stores.
CREATE OR REPLACE FUNCTION public.get_pos_backfill_progress(_location_id uuid)
RETURNS TABLE (integration_type text, card_state text, days_loaded integer, total_days integer, last_error text, job_open boolean)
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
    SELECT li.integration_type AS itype, li.backfill_status, li.backfill_days_completed, li.backfill_error
      FROM public.location_integrations li
     WHERE li.location_id = _location_id AND li.is_active = true
       AND li.integration_type IN ('qubeyond','clover','aloha','toast')
  LOOP
    IF r.itype = 'toast' THEN
      integration_type := 'toast';
      card_state := 'robot';
      SELECT count(DISTINCT sc.sale_date)::int INTO days_loaded FROM public.sales_cache sc
       WHERE sc.location_id = _location_id AND sc.sale_date >= current_date - 366 AND sc.sale_date < current_date;
      total_days := 366; last_error := NULL; job_open := false;
      RETURN NEXT; CONTINUE;
    END IF;
    v_task := public._pos_backfill_task_type(r.itype);
    v_open := public._pos_backfill_open_task(_location_id, v_task);
    SELECT EXISTS (SELECT 1 FROM public.maintenance_queue q WHERE q.location_id = _location_id AND q.task_type = v_task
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
      WHEN r.backfill_status = 'in_progress' THEN 'running'
      ELSE 'not_started' END;
    v_err := r.backfill_error;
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

-- Sweeper called by the queue processor (service role) at the start of each tick.
CREATE OR REPLACE FUNCTION public.sweep_pos_sales_backfills()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  q record;
  li record;
  n integer := 0;
BEGIN
  -- (a) stuck in processing ~15 min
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

  -- (b) stalled year load with no job: queue the next batch from the cursor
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
  RETURN n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.sweep_pos_sales_backfills() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_pos_sales_backfills() TO service_role;