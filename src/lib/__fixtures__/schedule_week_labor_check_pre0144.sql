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
