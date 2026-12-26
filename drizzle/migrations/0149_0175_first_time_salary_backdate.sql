-- Scheduling & Labor #10 (Jordan, Dec 26 2026): a FIRST-TIME salary may start on the first day of the
-- store's current pay period, only while that period is still open. Raises (anyone who already has or
-- had a salary) stay today or later. Enforced here on the server; the Edit Wage screen only mirrors it.
-- Nothing is changed in existing rows by applying this migration.

-- Earliest start this person may use for the given stores, plus why.
CREATE OR REPLACE FUNCTION public._salary_start_bounds(_user_id uuid, _location_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_first boolean;
  v_today date;
  v_earliest date;
  v_open boolean := true;
  l uuid;
  b record;
  d date;
BEGIN
  IF _user_id IS NULL OR coalesce(array_length(_location_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('first_time', false, 'period_open', false, 'earliest', NULL, 'today', NULL);
  END IF;
  -- First-time = this person has never had a salary row (live, ended or called off).
  v_first := NOT EXISTS (SELECT 1 FROM public.employee_salary s WHERE s.user_id = _user_id);
  v_today := public.business_date(_location_ids[1]);
  v_earliest := v_today;
  IF v_first THEN
    -- Every store in the split must still have its current pay period open, and the start may not
    -- reach back before any of those stores' current periods began.
    FOREACH l IN ARRAY _location_ids LOOP
      d := public.business_date(l);
      SELECT p.period_start, p.period_end INTO b FROM public._store_pay_period(l, d) p;
      IF EXISTS (SELECT 1 FROM public.pay_periods pp
                  WHERE pp.location_id = l AND pp.start_date = b.period_start AND pp.end_date = b.period_end
                    AND pp.status = 'closed') THEN
        v_open := false;
      END IF;
    END LOOP;
    IF v_open THEN
      SELECT max(p.period_start) INTO v_earliest
        FROM unnest(_location_ids) x(id)
        CROSS JOIN LATERAL public._store_pay_period(x.id, public.business_date(x.id)) p;
      v_earliest := least(coalesce(v_earliest, v_today), v_today);
    END IF;
  END IF;
  RETURN jsonb_build_object('first_time', v_first, 'period_open', v_open, 'earliest', v_earliest, 'today', v_today);
END $function$;

REVOKE ALL ON FUNCTION public._salary_start_bounds(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

-- What the Edit Wage screen shows: earliest allowed start date for this person and these stores.
CREATE OR REPLACE FUNCTION public.salary_start_bounds(_user_id uuid, _location_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public._salary_can_manage(_user_id, _location_ids) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  RETURN public._salary_start_bounds(_user_id, _location_ids);
END $function$;

REVOKE ALL ON FUNCTION public.salary_start_bounds(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salary_start_bounds(uuid, uuid[]) TO authenticated;

-- Guard: a past start is allowed only for the internal first-time backdate save.
CREATE OR REPLACE FUNCTION public._employee_salary_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_internal boolean := coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
                        AND current_user NOT IN ('authenticated', 'anon');
  v_backdate boolean := coalesce(current_setting('app.employee_salary_backdate', true), '') = 'on'
                        AND current_user NOT IN ('authenticated', 'anon');
  v_today date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT v_internal AND OLD.effective_from < public.business_date(OLD.location_id)
       AND OLD.effective_to IS DISTINCT FROM OLD.effective_from - 1 THEN
      RAISE EXCEPTION 'a salary that already started can only be ended, not deleted (past labor stays as booked)' USING ERRCODE = '22023';
    END IF;
    RETURN OLD;
  END IF;

  NEW.updated_at := now();
  IF NOT v_internal THEN
    v_today := public.business_date(NEW.location_id);
    IF TG_OP = 'INSERT' THEN
      IF NEW.effective_from < v_today AND NOT v_backdate THEN
        RAISE EXCEPTION 'salary start date must be today or later (store time) so past labor never changes' USING ERRCODE = '22023';
      END IF;
    ELSE
      IF OLD.effective_from < v_today AND (NEW.user_id, NEW.location_id, NEW.weekly_salary, NEW.effective_from)
           IS DISTINCT FROM (OLD.user_id, OLD.location_id, OLD.weekly_salary, OLD.effective_from) THEN
        RAISE EXCEPTION 'a salary that already started can only be ended; add a new salary from today for a raise' USING ERRCODE = '22023';
      END IF;
      IF NEW.effective_from <> OLD.effective_from AND NEW.effective_from < v_today THEN
        RAISE EXCEPTION 'salary start date must be today or later (store time)' USING ERRCODE = '22023';
      END IF;
      IF NEW.effective_to IS DISTINCT FROM OLD.effective_to AND OLD.effective_to IS NOT NULL AND OLD.effective_to < v_today - 1 THEN
        RAISE EXCEPTION 'a salary that already ended in the past cannot be changed' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF NEW.effective_to IS NOT NULL AND NEW.effective_to < v_today - 1
       AND (TG_OP = 'INSERT' OR NEW.effective_to IS DISTINCT FROM OLD.effective_to) THEN
      RAISE EXCEPTION 'salary can only end yesterday or later (store time) so finished days never change' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.employee_salary o
              WHERE o.user_id = NEW.user_id AND o.id <> NEW.id
                AND (o.effective_to IS NULL OR o.effective_to >= o.effective_from)        -- skip empty rows
                AND (NEW.effective_to IS NULL OR NEW.effective_to >= NEW.effective_from)
                AND o.effective_from <= coalesce(NEW.effective_to, 'infinity'::date)
                AND NEW.effective_from <= coalesce(o.effective_to, 'infinity'::date)) THEN
    RAISE EXCEPTION 'this person already has a salary on some of those days' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $function$;

-- Split guard: the store shares of a first-time backdated salary are written in the same save.
CREATE OR REPLACE FUNCTION public._employee_salary_split_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_internal boolean := (coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
                         OR coalesce(current_setting('app.employee_salary_backdate', true), '') = 'on')
                        AND current_user NOT IN ('authenticated', 'anon');
  v_sid uuid; r record;
BEGIN
  IF TG_OP = 'DELETE' THEN v_sid := OLD.salary_id; ELSE v_sid := NEW.salary_id; END IF;
  IF TG_OP = 'UPDATE' AND NEW.salary_id <> OLD.salary_id THEN
    RAISE EXCEPTION 'a store share cannot move to another salary' USING ERRCODE = '22023';
  END IF;
  IF NOT v_internal THEN
    SELECT es.effective_from, es.location_id INTO r FROM public.employee_salary es WHERE es.id = v_sid;
    IF FOUND AND r.effective_from < public.business_date(r.location_id) THEN
      RAISE EXCEPTION 'a store split that already started cannot change; save a new split from today (past days keep what was booked)' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.save_employee_salary(_user_id uuid, _weekly_salary numeric, _effective_from date, _splits jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record; v_id uuid; v_locs uuid[]; v_total numeric; v_n int; v_distinct int; v_bad int;
  v_bounds jsonb; v_backdate boolean := false;
BEGIN
  IF _user_id IS NULL OR _effective_from IS NULL
     OR _weekly_salary IS NULL OR _weekly_salary <= 0 OR _weekly_salary > 100000
     OR _splits IS NULL OR jsonb_typeof(_splits) <> 'array' OR jsonb_array_length(_splits) = 0 THEN
    RAISE EXCEPTION 'enter a weekly salary above $0, a start date and at least one store' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(s.loc ORDER BY s.pct DESC, s.ord), sum(s.pct), count(*), count(DISTINCT s.loc),
         count(*) FILTER (WHERE s.loc IS NULL OR s.pct IS NULL OR s.pct <= 0 OR s.pct > 100 OR s.pct <> round(s.pct, 2))
    INTO v_locs, v_total, v_n, v_distinct, v_bad
    FROM (SELECT nullif(x.e->>'location_id', '')::uuid AS loc, (x.e->>'percentage')::numeric AS pct, x.ord
            FROM jsonb_array_elements(_splits) WITH ORDINALITY AS x(e, ord)) s;
  IF v_bad > 0 OR v_distinct <> v_n THEN
    RAISE EXCEPTION 'each store needs one share above 0%% and up to 100%% (at most 2 decimals)' USING ERRCODE = '22023';
  END IF;
  IF v_total <> 100 THEN
    RAISE EXCEPTION 'store split must add up to exactly 100%% (it adds up to %)', v_total USING ERRCODE = '22023';
  END IF;
  IF NOT public._salary_can_manage(_user_id, v_locs) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_locs) l(id)
              WHERE NOT EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = _user_id AND ul.location_id = l.id)) THEN
    RAISE EXCEPTION 'every store in the split must be one of this person''s stores' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce((SELECT p.is_active FROM public.profiles p WHERE p.id = _user_id), false) THEN
    RAISE EXCEPTION 'this person is inactive' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.profiles p WHERE p.id = _user_id FOR UPDATE;  -- one save per person at a time

  IF _effective_from < public.business_date(v_locs[1]) THEN
    -- #10: only a first-time salary, back to the start of the current pay period, while it is open.
    v_bounds := public._salary_start_bounds(_user_id, v_locs);
    IF NOT (v_bounds->>'first_time')::boolean THEN
      RAISE EXCEPTION 'salary start date must be today or later (store time) so past labor never changes' USING ERRCODE = '22023';
    END IF;
    IF NOT (v_bounds->>'period_open')::boolean THEN
      RAISE EXCEPTION 'the current pay period is closed, so a first-time salary can start today or later' USING ERRCODE = '22023';
    END IF;
    IF _effective_from < (v_bounds->>'earliest')::date THEN
      RAISE EXCEPTION 'a first-time salary can start no earlier than % (the start of the current pay period)', (v_bounds->>'earliest') USING ERRCODE = '22023';
    END IF;
    v_backdate := true;
    PERFORM set_config('app.employee_salary_backdate', 'on', true);
  END IF;

  FOR r IN SELECT s.* FROM public.employee_salary s
            WHERE s.user_id = _user_id AND (s.effective_to IS NULL OR s.effective_to >= _effective_from)
              AND (s.effective_to IS NULL OR s.effective_to >= s.effective_from) LOOP
    IF NOT public._salary_can_manage(_user_id,
             ARRAY(SELECT sp.location_id FROM public.employee_salary_split sp WHERE sp.salary_id = r.id)) THEN
      RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
    END IF;
    IF r.effective_from >= _effective_from THEN
      DELETE FROM public.employee_salary s WHERE s.id = r.id;
    ELSE
      UPDATE public.employee_salary s SET effective_to = _effective_from - 1, ended_by_deactivation = false WHERE s.id = r.id;
    END IF;
  END LOOP;

  INSERT INTO public.employee_salary (user_id, location_id, weekly_salary, effective_from, created_by)
  VALUES (_user_id, v_locs[1], round(_weekly_salary, 2), _effective_from, auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.employee_salary_split (salary_id, location_id, percentage)
  SELECT v_id, nullif(x.e->>'location_id', '')::uuid, (x.e->>'percentage')::numeric
    FROM jsonb_array_elements(_splits) x(e);
  IF v_backdate THEN
    PERFORM set_config('app.employee_salary_backdate', 'off', true);
  END IF;
  RETURN v_id;
END $function$;
