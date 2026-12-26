CREATE OR REPLACE FUNCTION public._employee_salary_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_internal boolean := coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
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
      IF NEW.effective_from < v_today THEN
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
END $function$
;

CREATE OR REPLACE FUNCTION public._employee_salary_split_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_internal boolean := coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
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
END $function$
;

CREATE OR REPLACE FUNCTION public._employee_salary_split_total_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_sid uuid; v_home uuid; v_total numeric;
BEGIN
  IF TG_TABLE_NAME = 'employee_salary' THEN
    v_sid := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    v_sid := OLD.salary_id;
  ELSE
    v_sid := NEW.salary_id;
  END IF;
  SELECT es.location_id INTO v_home FROM public.employee_salary es WHERE es.id = v_sid;
  IF NOT FOUND THEN RETURN NULL; END IF;   -- period deleted in the same transaction
  SELECT coalesce(sum(sp.percentage), 0) INTO v_total FROM public.employee_salary_split sp WHERE sp.salary_id = v_sid;
  IF v_total <> 100 THEN
    RAISE EXCEPTION 'salary store split must add up to exactly 100%% (it adds up to %)', v_total USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary_split sp WHERE sp.salary_id = v_sid AND sp.location_id = v_home) THEN
    RAISE EXCEPTION 'salary home store must be one of its split stores' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION public._pay_period_bounds(_type text, _anchor date, _d date, OUT period_start date, OUT period_end date)
 RETURNS record
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    CASE
      WHEN _type = 'semimonthly' THEN
        CASE WHEN extract(day FROM _d) <= 15 THEN date_trunc('month', _d)::date
             ELSE (date_trunc('month', _d)::date + 15) END
      WHEN _type = 'monthly' THEN date_trunc('month', _d)::date
      ELSE COALESCE(_anchor, DATE '2025-11-03')
           + (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END)
             * floor((_d - COALESCE(_anchor, DATE '2025-11-03'))::numeric / (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END))::int
    END,
    CASE
      WHEN _type = 'semimonthly' THEN
        CASE WHEN extract(day FROM _d) <= 15 THEN date_trunc('month', _d)::date + 14
             ELSE (date_trunc('month', _d) + interval '1 month - 1 day')::date END
      WHEN _type = 'monthly' THEN (date_trunc('month', _d) + interval '1 month - 1 day')::date
      ELSE COALESCE(_anchor, DATE '2025-11-03')
           + (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END)
             * floor((_d - COALESCE(_anchor, DATE '2025-11-03'))::numeric / (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END))::int
           + (CASE WHEN _type = 'weekly' THEN 6 ELSE 13 END)
    END;
$function$
;

CREATE OR REPLACE FUNCTION public._salary_can_manage(_user_id uuid, _location_ids uuid[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(auth.role(), '') = 'service_role'
      OR (auth.uid() IS NOT NULL
          AND coalesce(public._wage_ladder_rank_of(auth.uid()), 0) >= 4
          AND public._can_view_employee_wage(auth.uid(), _user_id, NULL)
          AND coalesce(array_length(_location_ids, 1), 0) > 0
          AND NOT EXISTS (SELECT 1 FROM unnest(_location_ids) l(id)
                           WHERE l.id IS NULL
                              OR NOT (public.is_super_admin(auth.uid()) OR public.has_location_access(auth.uid(), l.id))))
$function$
;

CREATE OR REPLACE FUNCTION public._store_pay_period(_location_id uuid, _d date, OUT period_start date, OUT period_end date)
 RETURNS record
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT b.period_start, b.period_end
  FROM (SELECT 1) one
  LEFT JOIN public.labor_rules lr ON lr.location_id = _location_id
  CROSS JOIN LATERAL public._pay_period_bounds(COALESCE(lr.pay_period_type, 'biweekly'), lr.pay_period_start_date, _d) b
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION public.business_date(_location_id uuid, _at timestamp with time zone DEFAULT now())
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tz text;
  v_local timestamp;
  v_c int;
BEGIN
  SELECT ls.timezone INTO v_tz FROM public.location_settings ls WHERE ls.location_id = _location_id;
  v_tz := coalesce(v_tz, 'America/Los_Angeles');
  v_local := coalesce(_at, now()) AT TIME ZONE v_tz;

  SELECT (extract(hour FROM lh.close_time)::int + 3) % 24
    INTO v_c
    FROM public.location_hours lh
   WHERE lh.location_id = _location_id
     AND lh.day_of_week = extract(dow FROM (v_local::date - 1))::int
     AND lh.close_time IS NOT NULL
   LIMIT 1;
  v_c := coalesce(v_c, 5);

  IF v_c BETWEEN 1 AND 11 AND extract(hour FROM v_local)::int < v_c THEN
    RETURN v_local::date - 1;
  END IF;
  RETURN v_local::date;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.save_employee_salary(_user_id uuid, _weekly_salary numeric, _effective_from date, _splits jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record; v_id uuid; v_locs uuid[]; v_total numeric; v_n int; v_distinct int; v_bad int;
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
  IF _effective_from < public.business_date(v_locs[1]) THEN
    RAISE EXCEPTION 'salary start date must be today or later (store time) so past labor never changes' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.profiles p WHERE p.id = _user_id FOR UPDATE;  -- one save per person at a time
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
  RETURN v_id;
END $function$
;

