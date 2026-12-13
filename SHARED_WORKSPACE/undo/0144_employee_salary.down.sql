-- Undo for drizzle/migrations/0144_employee_salary.sql (Salary Update RC-123 + v2 splits / wage visibility ladder).
-- Puts the 5 server labor functions, the 2 wage read functions and payroll_hours back to their exact pre-0144 live
-- bodies (labor read 2026-12-11, wages + payroll_hours read 2026-12-12), restores the old wage_history read policy, then removes only
-- what 0144 added (incl. _wage_for_labor, get_visible_wages_batch, get_schedule_hidden_labor). Salary rows / splits entered by admins are lost with the tables (export them first if needed).
-- Punches, time_punches, _labor_pair_shifts, labor_day_totals, labor_shifts, labor_cache,
-- exports, wage_history rows and PTO were never touched, so there is nothing else to restore.
-- Revert the app code (Edit Wage salary + split, store-change / deactivation salary prompts, schedule salary read,
-- schedule wage ladder, payroll Summary / CSV / PDF Rate+Gross gating) first or together: the app tolerates the RPCs /
-- tables missing (salary save errors, schedule falls back to the pre-0144 wage reads and shows hourly only).

CREATE OR REPLACE FUNCTION public.get_current_wage(p_user_id uuid, p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_wage numeric; v_loc uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id
     AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NULL OR NOT public.has_location_access(auth.uid(), v_loc) THEN RETURN 15.00; END IF;
    RETURN public.store_blended_rate(v_loc, p_date);
  END IF;
  IF auth.uid() IS NULL OR (auth.uid() <> p_user_id AND NOT public.has_role_or_higher(auth.uid(), 'manager')) THEN
    RETURN 15.00;
  END IF;
  SELECT hourly_wage INTO v_wage FROM public.wage_history
   WHERE user_id = p_user_id AND effective_date <= p_date
   ORDER BY effective_date DESC LIMIT 1;
  IF v_wage IS NULL THEN
    SELECT hourly_wage INTO v_wage FROM public.profiles WHERE id = p_user_id;
  END IF;
  RETURN COALESCE(v_wage, 15.00);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_current_wages_batch(p_user_ids uuid[], p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, hourly_wage numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_privileged boolean; v_sm boolean; v_loc uuid; v_blend numeric := 15.00;
BEGIN
  v_privileged := auth.uid() IS NOT NULL AND public.has_role_or_higher(auth.uid(), 'manager');
  v_sm := auth.uid() IS NOT NULL AND NOT v_privileged
          AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role;
  IF v_sm THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NOT NULL AND public.has_location_access(auth.uid(), v_loc) THEN
      v_blend := public.store_blended_rate(v_loc, p_date);
    END IF;
  END IF;
  RETURN QUERY
  SELECT
    u.id AS user_id,
    CASE WHEN v_privileged OR u.id = auth.uid() THEN
      COALESCE(
        (SELECT wh.hourly_wage FROM wage_history wh
          WHERE wh.user_id = u.id AND wh.effective_date <= p_date
          ORDER BY wh.effective_date DESC LIMIT 1),
        p.hourly_wage, 15.00)
    WHEN v_sm THEN v_blend
    ELSE 15.00 END AS hourly_wage
  FROM unnest(p_user_ids) AS u(id)
  LEFT JOIN profiles p ON p.id = u.id;
END;
$function$;

-- payroll_hours back to its exact pre-0144 live body (get_current_wage fallback, wage never masked).
CREATE OR REPLACE FUNCTION public.payroll_hours(_location_id uuid, _start date, _end date)
RETURNS TABLE(user_id uuid, full_name text, wage numeric, wage_missing boolean, regular_hours numeric,
  ot_hours numeric, dt_hours numeric, pto_hours numeric, total_paid_hours numeric, open_shift_count integer, weeks jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_uid uuid := auth.uid(); v_org uuid; r record; v_rules jsonb; wsdow int;
  v_ws date; v_we date; u record; cls jsonb;
BEGIN
  SELECT organization_id INTO v_org FROM locations WHERE id = _location_id;
  IF v_uid IS NULL OR _location_id IS NULL OR NOT (
       public.has_role(v_uid, 'super_admin')
    OR (v_org IS NOT NULL AND public.is_org_admin(v_uid, v_org))
    OR (public.has_role_or_higher(v_uid, 'manager') AND public.has_location_access(v_uid, _location_id))) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  IF _start IS NULL OR _end IS NULL OR _end < _start OR (_end - _start) > 31 THEN
    RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM labor_rules WHERE location_id = _location_id LIMIT 1;
  wsdow := COALESCE(r.workweek_start_dow, 1);
  v_rules := jsonb_build_object('d_ot', r.daily_overtime_threshold, 'd_dt', r.daily_double_time_threshold,
    'w_ot', COALESCE(r.weekly_overtime_threshold, 40), 'seventh', COALESCE(r.seventh_day_rule,false),
    'max_wage', r.daily_ot_max_wage, 'window', COALESCE(r.daily_ot_window,'business_day'), 'wsdow', wsdow);
  v_ws := _start - ((extract(dow from _start)::int - wsdow + 7) % 7);
  v_we := _end + (6 - ((extract(dow from _end)::int - wsdow + 7) % 7));

  CREATE TEMP TABLE IF NOT EXISTS _ph_shifts ON COMMIT DROP AS
    SELECT * FROM public.labor_shifts(_location_id, v_ws, v_we) WITH NO DATA;
  TRUNCATE _ph_shifts;
  INSERT INTO _ph_shifts SELECT * FROM public.labor_shifts(_location_id, v_ws, v_we);

  CREATE TEMP TABLE IF NOT EXISTS _ph_pto(user_id uuid PRIMARY KEY, h numeric) ON COMMIT DROP;
  TRUNCATE _ph_pto;
  INSERT INTO _ph_pto SELECT a.user_id, sum(COALESCE(a.hours_requested,0)) FROM availability_requests a
    WHERE a.location_id = _location_id AND a.status = 'approved' AND a.request_type IN ('paid','vacation','sick')
      AND a.start_date BETWEEN _start AND _end GROUP BY a.user_id;

  FOR u IN
    SELECT ids.uid,
      (SELECT s.wage FROM _ph_shifts s WHERE s.user_id = ids.uid AND COALESCE(s.wage,0) > 0 ORDER BY s.business_date DESC, s.clock_in DESC LIMIT 1) sw
    FROM (SELECT s.user_id uid FROM _ph_shifts s WHERE s.business_date BETWEEN _start AND _end
          UNION SELECT p.user_id FROM _ph_pto p) ids
  LOOP
    wage := COALESCE(u.sw, NULLIF(public.get_current_wage(u.uid, _end), 0));
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', s.business_date, 'ci', s.clock_in,
             'co', COALESCE(s.clock_out, s.estimated_end), 'h', s.paid_hours)), '[]'::jsonb)
      INTO cls FROM _ph_shifts s WHERE s.user_id = u.uid AND NOT COALESCE(s.resolved_zero,false);
    cls := public._payroll_classify(cls, v_rules, wage);
    user_id := u.uid;
    SELECT p.full_name INTO full_name FROM profiles p WHERE p.id = u.uid;
    wage_missing := wage IS NULL;
    SELECT COALESCE(sum((x->>'reg')::numeric),0), COALESCE(sum((x->>'ot')::numeric),0),
           COALESCE(sum((x->>'dt')::numeric),0), COALESCE(sum((x->>'hours')::numeric),0)
      INTO regular_hours, ot_hours, dt_hours, total_paid_hours
      FROM jsonb_array_elements(cls) x WHERE (x->>'d')::date BETWEEN _start AND _end;
    pto_hours := COALESCE((SELECT h FROM _ph_pto p WHERE p.user_id = u.uid), 0);
    open_shift_count := (SELECT count(*) FROM _ph_shifts s WHERE s.user_id = u.uid
      AND s.business_date BETWEEN _start AND _end AND s.missing_clock_out AND NOT COALESCE(s.resolved_zero,false))::int;
    SELECT COALESCE(jsonb_agg(w ORDER BY w->>'week_start'), '[]'::jsonb) INTO weeks FROM (
      SELECT jsonb_build_object('week_start', x->>'week_start', 'days_worked', count(*),
        'total', sum((x->>'hours')::numeric), 'reg', sum((x->>'reg')::numeric), 'ot', sum((x->>'ot')::numeric),
        'dt', sum((x->>'dt')::numeric),
        'in_period_hours', sum((x->>'hours')::numeric) FILTER (WHERE (x->>'d')::date BETWEEN _start AND _end)) w
      FROM jsonb_array_elements(cls) x GROUP BY x->>'week_start') q;
    RETURN NEXT;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Wage history follows the wage ladder" ON public.wage_history;
DROP POLICY IF EXISTS "Admins can view all wage history" ON public.wage_history;
CREATE POLICY "Admins can view all wage history" ON public.wage_history
  FOR SELECT USING (is_super_admin(auth.uid()) OR has_role(auth.uid(), 'admin'::app_role));

CREATE OR REPLACE FUNCTION public._store_labor(_location_id uuid, _date date, _live boolean)
 RETURNS TABLE(source text, hours numeric, cost numeric, net_sales numeric, labor_pct numeric, is_live boolean, as_of timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_src text; v_today date; v_h numeric; v_c numeric; v_net numeric;
  v_live boolean := false; v_asof timestamptz; lc record;
BEGIN
  IF _location_id IS NULL OR _date IS NULL THEN RETURN; END IF;
  v_src := public.labor_source_for(_location_id);
  v_today := public.business_date(_location_id);

  SELECT sc.net_sales INTO v_net FROM public.sales_cache sc
   WHERE sc.location_id = _location_id AND sc.sale_date = _date
   ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;

  IF v_src <> 'punch_clock' THEN
    SELECT l.labor_hours, l.labor_cost, l.fetched_at INTO v_h, v_c, v_asof
      FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = v_src;
    v_live := (_date = v_today);
  ELSIF _date = v_today THEN
    SELECT t.hours, t.cost INTO v_h, v_c FROM public.labor_day_totals(_location_id, _date, _live) t;
    v_live := coalesce(_live, false);
    v_asof := now();
  ELSIF _date >= public.labor_new_rule_start() THEN
    SELECT l.* INTO lc FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = 'punch_clock';
    IF FOUND AND NOT coalesce(lc.is_stale, false) THEN
      v_h := lc.labor_hours; v_c := lc.labor_cost; v_asof := lc.fetched_at;
    ELSE
      SELECT t.hours, t.cost INTO v_h, v_c FROM public.labor_day_totals(_location_id, _date, false) t;
      v_asof := now();
    END IF;
  ELSE
    SELECT l.* INTO lc FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = 'punch_clock';
    IF FOUND AND NOT coalesce(lc.is_stale, false) AND coalesce(lc.labor_hours, 0) > 0 THEN
      v_h := lc.labor_hours; v_c := lc.labor_cost; v_asof := lc.fetched_at;
    ELSE
      SELECT t.hours, t.cost INTO v_h, v_c FROM public._legacy_labor_totals_for_date(_location_id, _date, false) t;
      v_asof := now();
    END IF;
  END IF;

  source := v_src; hours := v_h; cost := v_c; net_sales := v_net;
  labor_pct := CASE WHEN v_c IS NULL OR coalesce(v_net, 0) = 0 THEN NULL ELSE v_c / v_net * 100 END;
  is_live := v_live; as_of := v_asof;
  RETURN NEXT;
END;
$function$
;

CREATE OR REPLACE FUNCTION public._labor_pace_core(_location_id uuid, _date date, _smart boolean, _position boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_svc boolean := coalesce(auth.role(), '') = 'service_role';
  v_mgr boolean; v_tm boolean; v_dev boolean;
  v_now timestamptz := now();
  v_today date; v_date date; v_tz text; v_src text; v_mode text := 'live';
  v_sched_only boolean := false; v_asof timestamptz; v_ws timestamptz; v_we timestamptz;
  v_wh numeric; v_wc numeric; t record;
  v_sales record; v_goal numeric; v_pace numeric; v_psales numeric; v_psrc text; v_local timestamp;
  v_g jsonb; v_d jsonb; v_target numeric; v_pc numeric; v_pct numeric; v_status text;
  v_band numeric := public._labor_pace_on_track_band();
  v_smart boolean := false; v_use_pos boolean := false; v_close_at timestamptz; v_bandtxt text; v_dow int;
BEGIN
  IF _location_id IS NULL THEN RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023'; END IF;
  v_mgr := coalesce(v_uid IS NOT NULL AND public.has_role_or_higher(v_uid, 'shift_manager')
             AND (public.is_super_admin(v_uid) OR public.has_location_access(v_uid, _location_id)
                  OR public.has_brand_access_via_location(v_uid, _location_id)), false);
  v_tm := NOT v_mgr AND coalesce(v_uid IS NOT NULL AND public.has_role_or_higher(v_uid, 'team_member')
             AND public.has_location_access(v_uid, _location_id)
             AND public._org_role_permission_enabled(_location_id, 'team_member', 'view_sales'), false);
  v_dev := coalesce(v_uid IS NOT NULL AND public.punch_device_location(v_uid) = _location_id, false);
  IF NOT (v_svc OR v_mgr OR v_tm OR v_dev) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  v_today := public.business_date(_location_id);
  v_date := coalesce(_date, v_today);
  IF NOT (v_svc OR v_mgr) AND v_date <> v_today THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  SELECT ls.timezone INTO v_tz FROM public.location_settings ls WHERE ls.location_id = _location_id;
  v_tz := coalesce(v_tz, 'America/Los_Angeles');
  v_src := public.labor_source_for(_location_id);

  IF v_date < public.labor_new_rule_start() OR v_date < v_today
     OR _location_id = '5ce2f74e-7292-4ccd-84c1-7b8b28e4bc0d'::uuid THEN  -- Virginia St
    RETURN jsonb_build_object('location_id', _location_id, 'business_date', v_date, 'source', v_src,
                              'timezone', v_tz, 'mode', 'unavailable');
  END IF;

  SELECT w.start_at, w.end_at INTO v_ws, v_we FROM public.business_day_window(_location_id, v_date) w;

  IF v_date > v_today THEN
    v_sched_only := true; v_mode := 'schedule_only';
  ELSIF v_src = 'punch_clock' THEN
    SELECT x.hours, x.cost INTO v_wh, v_wc FROM public.labor_day_totals(_location_id, v_date, true) x;
    v_asof := v_now;
  ELSE
    SELECT l.labor_hours, l.labor_cost, l.fetched_at INTO v_wh, v_wc, v_asof
      FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = v_date AND l.source = v_src;
    IF v_asof IS NULL OR v_now - v_asof > interval '30 minutes' THEN
      v_sched_only := true; v_mode := 'schedule_only';
    END IF;
  END IF;

  SELECT sc.* INTO v_sales FROM public.sales_cache sc
   WHERE sc.location_id = _location_id AND sc.sale_date = v_date
   ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;
  v_goal := public._resolve_goal(_location_id, v_date);
  IF v_date = v_today AND v_sales.id IS NOT NULL THEN
    v_local := v_now AT TIME ZONE v_tz;
    v_pace := public.sales_pace_today(v_sales.hourly_data, v_sales.net_sales, v_sales.pace_adjusted_projection,
                                      v_sales.pace_calculated_at, extract(hour FROM v_local)::int,
                                      extract(minute FROM v_local)::int, v_now);
  END IF;
  IF coalesce(v_pace, 0) > 0 THEN
    v_psales := greatest(v_pace, coalesce(v_sales.net_sales, 0)); v_psrc := 'pace';
  ELSIF coalesce(v_goal, 0) > 0 THEN
    v_psales := v_goal; v_psrc := 'goal';
  END IF;

  -- Smart Close (closers only). Off unless the store is switched on.
  IF NOT v_sched_only AND v_src IN ('punch_clock', 'toast') AND v_date = v_today THEN
    SELECT coalesce(_smart, s.enabled, false), coalesce(_position, s.use_position, false)
      INTO v_smart, v_use_pos
      FROM (SELECT 1) one
      LEFT JOIN public.labor_smart_close_settings s ON s.location_id = _location_id;
    v_smart := coalesce(v_smart, false); v_use_pos := coalesce(v_use_pos, false);
  END IF;
  IF v_smart THEN
    v_close_at := public._labor_close_at(_location_id, v_date, v_tz);
    v_dow := extract(dow FROM v_date)::int;
    v_bandtxt := CASE WHEN coalesce(v_goal, 0) > 0 AND coalesce(v_pace, 0) > 0 THEN public._labor_sales_band(v_pace / v_goal * 100) END;
  END IF;

  WITH sh AS (
    SELECT ss.id, ss.user_id, st.position::text AS position,
           greatest((v_date + ss.start_time) AT TIME ZONE v_tz, v_ws) AS s_start,
           least(((v_date + ss.end_time) + CASE WHEN ss.end_time <= ss.start_time THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE v_tz, v_we) AS s_end
      FROM public.scheduled_shifts ss
      JOIN public.schedules s ON s.id = ss.schedule_id AND s.location_id = _location_id
      LEFT JOIN public.shift_templates st ON st.id = ss.template_id
     WHERE ss.shift_date = v_date AND ss.user_id IS NOT NULL
       AND NOT coalesce(ss.is_time_off, false) AND NOT coalesce(ss.is_phantom, false)
       AND NOT coalesce(ss.is_coverage_only, false)
       AND ss.start_time IS NOT NULL AND ss.end_time IS NOT NULL
  ),
  pr AS (
    SELECT * FROM public._labor_pace_pairs(_location_id, v_date, CASE WHEN v_sched_only THEN NULL ELSE v_src END)
  ),
  mp AS (
    SELECT pr.*, m.id AS sid
      FROM pr LEFT JOIN LATERAL (
        SELECT sh.id FROM sh
         WHERE sh.user_id = pr.user_id
           AND (sh.id = pr.shift_id
                OR ((pr.shift_id IS NULL OR NOT EXISTS (SELECT 1 FROM sh s2 WHERE s2.id = pr.shift_id))
                    AND tstzrange(pr.clock_in, coalesce(pr.clock_out, v_now)) && tstzrange(sh.s_start, sh.s_end)))
         ORDER BY (sh.id = pr.shift_id) DESC NULLS LAST, abs(extract(epoch FROM sh.s_start - pr.clock_in)) LIMIT 1) m ON true
  ),
  se AS (
    SELECT sh.id, sh.user_id, sh.position, sh.s_start, sh.s_end, ev.remaining_sec, ev.state, ev.late_minutes, ev.early_out_minutes,
           agg.on_break, agg.first_in, agg.last_out, ev.break_sec
      FROM sh
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS npairs, bool_or(mp.is_open) AS open_any, bool_or(mp.on_break) AS on_break,
               min(mp.clock_in) AS first_in, max(mp.clock_out) FILTER (WHERE NOT mp.is_open) AS last_out,
               coalesce(sum(mp.taken_unpaid_sec), 0) AS taken
          FROM mp WHERE mp.sid = sh.id) agg
      CROSS JOIN LATERAL public._labor_pace_shift_eval(sh.s_start, sh.s_end, agg.npairs, agg.open_any, agg.first_in,
                                               agg.last_out, v_now, v_src, v_sched_only,
                                               public._labor_pace_break_owed_sec(_location_id, extract(epoch FROM sh.s_end - sh.s_start) / 3600),
                                               agg.taken, coalesce(agg.on_break, false)) ev
  ),
  sm AS (
    SELECT se.*, a.exp_out, a.remaining_sec AS rem2
      FROM se CROSS JOIN LATERAL public._labor_smart_close_adjust(se.state, se.s_end, v_now, se.remaining_sec,
              CASE WHEN v_smart AND public._labor_closer_rule(se.s_end, v_close_at, (SELECT max(x.s_end) FROM sh x)) IS NOT NULL
                  THEN public._labor_close_predict_min(_location_id, se.user_id, v_dow, v_bandtxt,
                                                       CASE WHEN v_use_pos THEN se.position END, NULL, v_use_pos) END) a
  ),
  un AS (
    SELECT mp.user_id, mp.clock_in, mp.on_break, te.e AS t_end, mp.est_end
      FROM mp CROSS JOIN LATERAL (SELECT public._labor_pace_template_end(_location_id, v_date, mp.clock_in, v_tz) AS e) te
     WHERE mp.sid IS NULL AND mp.is_open
  ),
  items AS (
    SELECT sm.user_id, sm.s_start AS sched_start, sm.s_end AS sched_end, sm.first_in AS actual_in, sm.last_out AS actual_out,
           sm.rem2 AS remaining_sec, sm.state, sm.late_minutes, sm.early_out_minutes, coalesce(sm.on_break, false) AS on_break,
           NULL::boolean AS from_template, sm.break_sec, sm.exp_out, sm.rem2 - sm.remaining_sec AS add_sec
      FROM sm
    UNION ALL
    SELECT un.user_id, NULL::timestamptz, least(coalesce(un.t_end, un.est_end), v_we), un.clock_in, NULL::timestamptz,
           greatest(extract(epoch FROM least(coalesce(un.t_end, un.est_end), v_we) - v_now), 0), 'unscheduled', 0, 0,
           un.on_break, un.t_end IS NOT NULL, 0::numeric, NULL::timestamptz, 0::numeric
      FROM un
  ),
  wk AS (
    SELECT u.user_id, u.paid_hours, u.wage FROM public.labor_day_user_totals(_location_id, v_date, true) u
     WHERE v_src = 'punch_clock' AND NOT v_sched_only
    UNION ALL
    SELECT pr.user_id, sum(pr.worked_sec) / 3600, NULL::numeric FROM pr WHERE v_src = 'toast' GROUP BY pr.user_id
  ),
  ppl AS (
    SELECT x.user_id FROM items x UNION SELECT wk.user_id FROM wk
  ),
  per AS (
    SELECT p.user_id,
           coalesce(nullif(pf.nickname, ''), pf.full_name) AS name,
           coalesce(wk.paid_hours, 0) AS worked_h,
           coalesce((SELECT sum(i.remaining_sec) FROM items i WHERE i.user_id = p.user_id), 0) / 3600 AS rem_h,
           coalesce(wk.wage,
             (SELECT wh.hourly_wage FROM public.wage_history wh
               WHERE wh.user_id = p.user_id AND wh.effective_date <= v_date AND wh.hourly_wage IS NOT NULL
               ORDER BY wh.effective_date DESC, wh.created_at DESC, wh.id DESC LIMIT 1),
             pf.hourly_wage) AS wage,
           (SELECT jsonb_agg(jsonb_build_object(
                     'scheduled_start', i.sched_start, 'scheduled_end', i.sched_end,
                     'actual_in', i.actual_in, 'actual_out', i.actual_out, 'state', i.state,
                     'late_minutes', i.late_minutes, 'early_out_minutes', i.early_out_minutes,
                     'remaining_hours', round(i.remaining_sec / 3600, 2), 'on_break', i.on_break,
                     'end_from_template', i.from_template,
                     'break_deducted_minutes', round(i.break_sec / 60))
                     || CASE WHEN i.exp_out IS NOT NULL THEN jsonb_build_object('expected_out', i.exp_out) ELSE '{}'::jsonb END
                   ORDER BY coalesce(i.sched_start, i.actual_in))
              FROM items i WHERE i.user_id = p.user_id) AS shifts,
           (SELECT i.state FROM items i WHERE i.user_id = p.user_id
             ORDER BY array_position(ARRAY['over_schedule','working','unscheduled','late_not_in','not_started','scheduled','done'], i.state)
             LIMIT 1) AS state,
           coalesce((SELECT bool_or(i.on_break) FROM items i WHERE i.user_id = p.user_id), false) AS on_break
      FROM ppl p
      LEFT JOIN wk ON wk.user_id = p.user_id
      LEFT JOIN public.profiles pf ON pf.id = p.user_id
  )
  SELECT
    coalesce(sum(per.rem_h), 0) AS rem_h,
    coalesce(sum(per.rem_h * per.wage), 0) AS rem_c,
    (count(*) FILTER (WHERE per.wage IS NULL AND (per.worked_h + per.rem_h) > 0))::int AS wage_missing,
    (SELECT count(*) FROM items WHERE state = 'unscheduled')::int AS unscheduled,
    (SELECT count(*) FROM items WHERE state = 'late_not_in')::int AS late_not_in,
    (SELECT count(*) FROM items WHERE state = 'over_schedule')::int AS over_schedule,
    (SELECT count(*) FROM items WHERE on_break)::int AS on_break,
    coalesce((SELECT round(sum(add_sec) / 60) FROM items), 0)::int AS smart_min,
    coalesce((SELECT sum(late_minutes) FROM items), 0)::int AS late_min,
    coalesce((SELECT sum(early_out_minutes) FROM items), 0)::int AS early_min,
    coalesce((SELECT round(sum(break_sec) / 60) FROM items), 0)::int AS break_min,
    coalesce(jsonb_agg(jsonb_build_object(
      'user_id', per.user_id, 'name', per.name, 'state', per.state, 'on_break', per.on_break,
      'worked_hours', round(per.worked_h, 2), 'remaining_hours', round(per.rem_h, 2),
      'wage_missing', per.wage IS NULL, 'shifts', coalesce(per.shifts, '[]'::jsonb))
      ORDER BY per.name) FILTER (WHERE per.user_id IS NOT NULL), '[]'::jsonb) AS people
  INTO t FROM per;

  v_g := public._labor_goals_resolve(_location_id);
  v_d := v_g->'days'->((extract(isodow FROM v_date)::int - 1)::text);
  IF v_d = 'null'::jsonb THEN v_d := NULL; END IF;
  v_target := (coalesce(v_d, v_g->'weekly') #>> '{}')::numeric;

  v_pc := CASE WHEN v_sched_only THEN 0 ELSE coalesce(v_wc, 0) END + t.rem_c;
  v_pct := CASE WHEN coalesce(v_psales, 0) > 0 THEN v_pc / v_psales * 100 END;
  v_status := CASE WHEN v_pct IS NULL OR v_target IS NULL THEN NULL
                   WHEN v_pct < v_target - v_band THEN 'ahead'
                   WHEN v_pct > v_target + v_band THEN 'behind'
                   ELSE 'on_track' END;

  RETURN jsonb_build_object(
    'location_id', _location_id, 'business_date', v_date, 'source', v_src, 'timezone', v_tz,
    'mode', v_mode, 'as_of', v_asof, 'computed_at', v_now,
    'worked_hours', CASE WHEN v_sched_only THEN NULL ELSE v_wh END,
    'worked_labor_dollars', CASE WHEN v_sched_only THEN NULL ELSE v_wc END,
    'remaining_scheduled_hours', round(t.rem_h, 2),
    'remaining_labor_dollars', round(t.rem_c, 2),
    'pace_hours', round(CASE WHEN v_sched_only THEN 0 ELSE coalesce(v_wh, 0) END + t.rem_h, 2),
    'pace_labor_dollars', round(v_pc, 2),
    'sales_pace', round(v_psales, 2), 'sales_pace_source', v_psrc,
    'pace_labor_pct', round(v_pct, 2),
    'target_labor_pct', v_target,
    'target_labor_dollars', CASE WHEN v_target IS NOT NULL AND v_psales > 0 THEN round(v_target * v_psales / 100, 2) END,
    'variance_pct', CASE WHEN v_pct IS NOT NULL AND v_target IS NOT NULL THEN round(v_pct - v_target, 2) END,
    'status', v_status,
    'wage_missing_count', t.wage_missing, 'unscheduled_count', t.unscheduled,
    'late_not_in_count', t.late_not_in, 'over_schedule_count', t.over_schedule, 'on_break_count', t.on_break,
    'late_minutes', t.late_min, 'early_out_minutes', t.early_min,
    'break_deducted_minutes', t.break_min, 'on_track_band_pct', v_band,
    'smart_close', v_smart, 'smart_close_minutes', CASE WHEN v_smart THEN t.smart_min ELSE 0 END,
    'people', CASE WHEN v_svc OR v_mgr THEN t.people ELSE '[]'::jsonb END);
END $function$
;

CREATE OR REPLACE FUNCTION public._labor_scheduled_labor(_location_id uuid, _date date)
 RETURNS TABLE(dollars numeric, pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_goal numeric;
BEGIN
  v_goal := public._resolve_goal(_location_id, _date);
  RETURN QUERY
  WITH sh AS (
    SELECT ss.user_id,
           extract(epoch FROM (( (_date + ss.end_time) + CASE WHEN ss.end_time <= ss.start_time THEN interval '1 day' ELSE interval '0' END)
                               - (_date + ss.start_time))) / 3600 AS gross_h
      FROM public.scheduled_shifts ss
      JOIN public.schedules s ON s.id = ss.schedule_id AND s.location_id = _location_id
     WHERE ss.shift_date = _date AND ss.user_id IS NOT NULL
       AND NOT coalesce(ss.is_time_off, false) AND NOT coalesce(ss.is_phantom, false)
       AND NOT coalesce(ss.is_coverage_only, false)
       AND ss.start_time IS NOT NULL AND ss.end_time IS NOT NULL
  ),
  per AS (
    SELECT sh.user_id,
           greatest(sh.gross_h - public._labor_pace_break_owed_sec(_location_id, sh.gross_h) / 3600, 0) AS paid_h,
           coalesce((SELECT wh.hourly_wage FROM public.wage_history wh
              WHERE wh.user_id = sh.user_id AND wh.effective_date <= _date AND wh.hourly_wage IS NOT NULL
              ORDER BY wh.effective_date DESC, wh.created_at DESC, wh.id DESC LIMIT 1),
             pf.hourly_wage) AS wage
      FROM sh JOIN public.profiles pf ON pf.id = sh.user_id
  )
  SELECT round(coalesce(sum(per.paid_h * per.wage), 0), 2),
         CASE WHEN coalesce(v_goal, 0) > 0 THEN round(coalesce(sum(per.paid_h * per.wage), 0) / v_goal * 100, 2) END
    FROM per;
END $function$
;

CREATE OR REPLACE FUNCTION public.fill_labor_pace_scorecard()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record; v_src text; v_cost numeric; v_sales numeric; v_pct numeric; v_n int := 0;
BEGIN
  FOR r IN SELECT * FROM public.labor_pace_scorecard x
            WHERE x.filled_at IS NULL AND x.business_date < public.business_date(x.location_id)
              AND x.business_date >= current_date - 14 LOOP
    v_src := public.labor_source_for(r.location_id);
    IF v_src = 'punch_clock' THEN
      SELECT t.cost INTO v_cost FROM public.labor_day_totals(r.location_id, r.business_date, false) t;
    ELSE
      SELECT l.labor_cost INTO v_cost FROM public.labor_cache l
       WHERE l.location_id = r.location_id AND l.labor_date = r.business_date AND l.source = v_src;
    END IF;
    SELECT sc.net_sales INTO v_sales FROM public.sales_cache sc
     WHERE sc.location_id = r.location_id AND sc.sale_date = r.business_date ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;
    v_pct := CASE WHEN coalesce(v_sales, 0) > 0 AND v_cost IS NOT NULL THEN round(v_cost / v_sales * 100, 2) END;
    UPDATE public.labor_pace_scorecard x SET
      final_sales = v_sales, final_labor_dollars = round(v_cost, 2), actual_pct = v_pct,
      scheduled_miss = round(x.scheduled_pct - v_pct, 2),
      plain_miss = round(x.plain_pct - v_pct, 2), smart_miss = round(x.smart_pct - v_pct, 2),
      pos_miss = round(x.pos_pct - v_pct, 2),
      closers = coalesce((SELECT jsonb_agg(c || jsonb_build_object('actual_out', o.actual_out,
                  'predicted_vs_actual_min', round(extract(epoch FROM o.actual_out - (c->>'expected_out')::timestamptz) / 60)))
                  FROM jsonb_array_elements(x.closers) c
                  LEFT JOIN LATERAL (SELECT o.actual_out FROM public.labor_shift_outcomes o
                     WHERE o.location_id = x.location_id AND o.business_date = x.business_date
                       AND o.user_id = (c->>'user_id')::uuid AND o.scheduled_end = (c->>'scheduled_end')::timestamptz LIMIT 1) o ON true), '[]'::jsonb),
      filled_at = CASE WHEN v_pct IS NOT NULL THEN now() END
     WHERE x.location_id = r.location_id AND x.business_date = r.business_date AND x.checkpoint = r.checkpoint;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $function$
;

CREATE OR REPLACE FUNCTION public._schedule_week_labor_check(_schedule_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE sc record; v_rules jsonb; v_pay jsonb; v_hours numeric := 0; v_cost numeric := 0; v_sales numeric;
  v_target numeric; v_pct numeric; v_reason text; v_days jsonb; v_people jsonb; v_any_day boolean;
  v_ot numeric; v_wk numeric; v_sm boolean;
BEGIN
  SELECT * INTO sc FROM schedules WHERE id = _schedule_id;
  IF sc IS NULL THEN RAISE EXCEPTION 'schedule_not_found'; END IF;

  v_sm := auth.uid() IS NOT NULL AND NOT public.has_role_or_higher(auth.uid(), 'manager')
          AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role;

  SELECT to_jsonb(lr) INTO v_rules FROM labor_rules lr WHERE lr.location_id = sc.location_id;
  v_ot := coalesce((v_rules->>'daily_overtime_threshold')::numeric, 0);
  v_wk := nullif((v_rules->>'weekly_overtime_threshold')::numeric, 0);

  v_target := public.labor_goal_pct(sc.location_id, NULL);
  IF v_target IS NULL THEN
    SELECT labor_percentage_target INTO v_target FROM location_settings WHERE location_id = sc.location_id;
  END IF;

  SELECT public.labor_week_pay(coalesce(jsonb_agg(jsonb_build_object(
      'user_id', s.user_id, 'shift_date', s.shift_date, 'start_time', s.start_time, 'end_time', s.end_time,
      'wage', CASE WHEN v_sm THEN public.store_blended_rate(sc.location_id, s.shift_date)
              ELSE coalesce((SELECT wh.hourly_wage FROM wage_history wh
                         WHERE wh.user_id = s.user_id AND wh.effective_date <= s.shift_date
                         ORDER BY wh.effective_date DESC LIMIT 1), pr.hourly_wage, 15) END)), '[]'::jsonb), v_rules)
  INTO v_pay
  FROM scheduled_shifts s LEFT JOIN profiles pr ON pr.id = s.user_id
  WHERE s.schedule_id = _schedule_id AND s.user_id IS NOT NULL
    AND NOT coalesce(s.is_time_off, false) AND NOT coalesce(s.is_phantom, false);

  WITH d AS (
    SELECT g::date AS day, (g::date - sc.week_start_date) AS idx
    FROM generate_series(sc.week_start_date, sc.week_start_date + 6, interval '1 day') g
  ), p AS (
    SELECT DISTINCT ON (c.sale_date) c.sale_date,
      coalesce(nullif(c.override_projection,0), c.living_projection, c.initial_projection, 0) AS proj
    FROM sales_cache c WHERE c.location_id = sc.location_id AND c.sale_date BETWEEN sc.week_start_date AND sc.week_start_date + 6
    ORDER BY c.sale_date, coalesce(nullif(c.override_projection,0), c.living_projection, c.initial_projection, 0) DESC NULLS LAST
  ), dl AS (
    SELECT (x->>'date')::date AS day, (x->>'hours')::numeric AS hrs, (x->>'cost')::numeric AS cost
    FROM jsonb_array_elements(v_pay->'days') x
  ), dd AS (
    SELECT d.day, coalesce(p.proj,0) AS sales,
      coalesce(dl.hrs, 0) AS hrs, coalesce(dl.cost, 0) AS cost,
      coalesce(public.labor_goal_pct(sc.location_id, d.day), v_target) AS target
    FROM d LEFT JOIN p ON p.sale_date = d.day
      
      LEFT JOIN dl ON dl.day = d.day
  ), dp AS (
    SELECT dd.*, CASE WHEN dd.sales > 0 THEN round(dd.cost / dd.sales * 100, 1) END AS pct FROM dd
  )
  SELECT coalesce(sum(hrs), 0), coalesce(sum(cost), 0), sum(sales),
    jsonb_agg(jsonb_build_object('date', day, 'projected_sales', sales, 'target_pct', target,
        'scheduled_hours', round(hrs, 2), 'scheduled_cost', round(cost, 2), 'labor_pct', pct,
        'over_goal', coalesce(pct > target, false)) ORDER BY day),
    coalesce(bool_or(pct > target), false)
  INTO v_hours, v_cost, v_sales, v_days, v_any_day
  FROM dp;

  SELECT coalesce(jsonb_agg(o ORDER BY o->>'name'), '[]'::jsonb) INTO v_people FROM (
    SELECT jsonb_build_object('user_id', pp->>'user_id', 'name', pr.full_name,
      'week_hours', round((pp->>'week_hours')::numeric, 2),
      'over_weekly', coalesce(v_wk IS NOT NULL AND (pp->>'week_hours')::numeric > v_wk, false),
      'weekly_threshold', v_wk,
      'days_over_daily', coalesce((SELECT jsonb_agg(jsonb_build_object('date', dy->>'date', 'hours', round((dy->>'hours')::numeric, 2)) ORDER BY dy->>'date')
          FROM jsonb_array_elements(pp->'days') dy WHERE v_ot > 0 AND (dy->>'hours')::numeric > v_ot), '[]'::jsonb),
      'seventh_day', (SELECT dy->>'date' FROM jsonb_array_elements(pp->'days') dy WHERE (dy->>'seventh_day')::boolean LIMIT 1)) AS o
    FROM jsonb_array_elements(v_pay->'people') pp LEFT JOIN profiles pr ON pr.id = (pp->>'user_id')::uuid
  ) q
  WHERE (o->>'over_weekly')::boolean OR jsonb_array_length(o->'days_over_daily') > 0
     OR o->>'seventh_day' IS NOT NULL;

  IF v_sales IS NOT NULL AND v_sales > 0 THEN v_pct := round(v_cost / v_sales * 100, 1); END IF;
  IF v_target IS NULL THEN v_reason := 'no_target';
  ELSIF v_sales IS NULL THEN v_reason := 'no_projection';
  ELSIF v_sales <= 0 THEN v_reason := 'zero_sales';
  ELSIF v_pct > v_target THEN v_reason := 'over_goal';
  ELSIF v_any_day THEN v_reason := 'day_over_goal';
  END IF;

  RETURN jsonb_build_object('scheduled_hours', round(v_hours, 2), 'scheduled_cost', round(v_cost, 2),
    'projected_sales', round(v_sales, 2), 'labor_pct', v_pct, 'target_pct', v_target,
    'misses_goal', v_reason IS NOT NULL, 'reason', v_reason,
    'week_over_goal', coalesce(v_pct > v_target, false),
    'days', coalesce(v_days, '[]'::jsonb), 'people', v_people);
END $function$
;

DROP FUNCTION IF EXISTS public.get_schedule_hidden_labor(uuid, date, date);
DROP FUNCTION IF EXISTS public.get_visible_wages_batch(uuid[], date, uuid);
DROP FUNCTION IF EXISTS public._wage_for_labor(uuid, date);  -- after get_current_wage / payroll_hours are restored above
DROP TRIGGER IF EXISTS trg_zz_employee_salary_active ON public.profiles;
DROP FUNCTION IF EXISTS public._employee_salary_on_active_change();
DROP FUNCTION IF EXISTS public.get_salary_labor(uuid, date, date);
DROP FUNCTION IF EXISTS public.end_employee_salary(uuid, date);
DROP FUNCTION IF EXISTS public.save_employee_salary(uuid, numeric, date, jsonb);
DROP FUNCTION IF EXISTS public.save_employee_salary(uuid, uuid, numeric, date);  -- v1 signature, if ever applied
DROP FUNCTION IF EXISTS public._salary_can_manage(uuid, uuid[]);
DROP FUNCTION IF EXISTS public._salary_can_manage(uuid);
DROP FUNCTION IF EXISTS public._salary_labor_adjustment(uuid, date, boolean);
DROP FUNCTION IF EXISTS public._salary_hourly_offset(uuid, date, boolean);
DROP FUNCTION IF EXISTS public._salary_covers_user(uuid, date);
DROP FUNCTION IF EXISTS public._salary_labor_for_date(uuid, date);
DROP FUNCTION IF EXISTS public._salary_people_for_date(uuid, date);
DROP FUNCTION IF EXISTS public._salary_week_open_days(uuid, date);
DROP FUNCTION IF EXISTS public._salary_store_open(uuid, date);
DROP TABLE IF EXISTS public.employee_salary_split;  -- drops its policy, index and triggers
DROP TABLE IF EXISTS public.employee_salary;  -- drops its policy, indexes and triggers
DROP FUNCTION IF EXISTS public._employee_salary_guard();
DROP FUNCTION IF EXISTS public._employee_salary_split_guard();
DROP FUNCTION IF EXISTS public._employee_salary_split_total_check();
DROP FUNCTION IF EXISTS public._can_view_salary(uuid);
DROP FUNCTION IF EXISTS public.can_view_employee_wage(uuid, uuid);
DROP FUNCTION IF EXISTS public._can_view_employee_wage(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._wage_ladder_rank_of(uuid);
DROP FUNCTION IF EXISTS public._wage_ladder_rank(text);
