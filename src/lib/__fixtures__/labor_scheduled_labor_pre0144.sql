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
