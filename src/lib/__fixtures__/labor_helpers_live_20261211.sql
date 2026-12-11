-- Live definitions read 2026-12-11 (SELECT only) of helpers the 0144 tests run for real. Not changed by 0144.
CREATE OR REPLACE FUNCTION public._labor_ot_span(a numeric, b numeric, ot_thr numeric, dt_thr numeric)
 RETURNS TABLE(ot numeric, dt numeric)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN ot_thr > 0 THEN greatest(0, least(b, CASE WHEN dt_thr > 0 THEN dt_thr ELSE b END) - greatest(a, ot_thr)) ELSE 0 END,
         CASE WHEN dt_thr > 0 THEN greatest(0, b - greatest(a, dt_thr)) ELSE 0 END
$function$

;
CREATE OR REPLACE FUNCTION public._labor_pace_shift_eval(_s_start timestamp with time zone, _s_end timestamp with time zone, _npairs integer, _open boolean, _first_in timestamp with time zone, _last_out timestamp with time zone, _now timestamp with time zone, _src text, _schedule_only boolean, _owed_sec numeric, _taken_sec numeric, _on_break boolean, OUT remaining_sec numeric, OUT state text, OUT late_minutes integer, OUT early_out_minutes integer, OUT break_sec numeric)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_taken_known boolean := true;
BEGIN
  late_minutes := 0; early_out_minutes := 0; break_sec := 0;
  IF _schedule_only THEN
    remaining_sec := greatest(extract(epoch FROM _s_end - _s_start), 0); state := 'scheduled';
  ELSIF _src IS DISTINCT FROM 'punch_clock' AND _src IS DISTINCT FROM 'toast' THEN
    remaining_sec := greatest(extract(epoch FROM _s_end - greatest(_s_start, _now)), 0);
    state := CASE WHEN _now < _s_start THEN 'not_started' WHEN _now >= _s_end THEN 'done' ELSE 'working' END;
    -- POS stores: no per-person breaks, so only a shift that hasn't started gets its break taken off.
    v_taken_known := state = 'not_started';
  ELSIF coalesce(_npairs, 0) > 0 THEN
    late_minutes := greatest(floor(extract(epoch FROM _first_in - _s_start) / 60), 0)::int;
    IF coalesce(_open, false) THEN
      remaining_sec := greatest(extract(epoch FROM _s_end - _now), 0);
      state := CASE WHEN _now > _s_end THEN 'over_schedule' ELSE 'working' END;
    ELSE
      remaining_sec := 0; state := 'done';
      IF _last_out IS NOT NULL AND _last_out < _s_end THEN
        early_out_minutes := floor(extract(epoch FROM _s_end - _last_out) / 60)::int;
      END IF;
    END IF;
  ELSE
    remaining_sec := greatest(extract(epoch FROM _s_end - _s_start), 0);
    state := CASE WHEN _now < _s_start THEN 'not_started' ELSE 'late_not_in' END;
  END IF;
  -- Required break not yet taken comes off the remaining time. On a break now = being taken.
  IF v_taken_known AND NOT coalesce(_on_break, false) AND remaining_sec > 0 THEN
    break_sec := least(greatest(coalesce(_owed_sec, 0) - CASE WHEN _schedule_only THEN 0 ELSE coalesce(_taken_sec, 0) END, 0), remaining_sec);
    remaining_sec := remaining_sec - break_sec;
  END IF;
END $function$

;
CREATE OR REPLACE FUNCTION public._labor_smart_close_adjust(_state text, _s_end timestamp with time zone, _now timestamp with time zone, _remaining_sec numeric, _pred_min numeric, OUT exp_out timestamp with time zone, OUT remaining_sec numeric)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF _pred_min IS NULL OR _state NOT IN ('working', 'not_started', 'late_not_in') OR _now >= _s_end THEN
    exp_out := NULL; remaining_sec := _remaining_sec; RETURN;
  END IF;
  exp_out := greatest(_s_end + _pred_min * interval '1 minute', _now);
  remaining_sec := greatest(_remaining_sec + extract(epoch FROM exp_out - _s_end), 0);
END $function$

;
CREATE OR REPLACE FUNCTION public._labor_closer_rule(_s_end timestamp with time zone, _close_at timestamp with time zone, _latest_end timestamp with time zone)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN _close_at IS NOT NULL AND _s_end >= _close_at AND _latest_end IS NOT NULL AND _s_end >= _latest_end - interval '30 minutes' THEN 'both'
    WHEN _close_at IS NOT NULL AND _s_end >= _close_at THEN 'hours'
    WHEN _latest_end IS NOT NULL AND _s_end >= _latest_end - interval '30 minutes' THEN 'latest' END
$function$

;
CREATE OR REPLACE FUNCTION public._labor_pace_on_track_band()
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT 0.5::numeric $function$

;
CREATE OR REPLACE FUNCTION public.labor_day_user_totals(_location_id uuid, _date date, _live boolean)
 RETURNS TABLE(user_id uuid, paid_hours numeric, unpaid_break_hours numeric, wage numeric, cost numeric, wage_missing boolean, open_shift boolean, unclosed_break_count integer, ot_hours numeric, dt_hours numeric, premium_cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH g AS (
    SELECT s.user_id,
           sum(s.worked_sec) AS worked,
           sum(s.unpaid_sec) AS unpaid,
           bool_or(s.missing_clock_out AND NOT s.open_shift_live) AS open_shift,
           sum(s.unclosed_break_count)::int AS unc
      FROM public._labor_pair_shifts(_location_id, _date, _live) s
     GROUP BY s.user_id
  ), w AS (
    SELECT g.*,
           coalesce(
             (SELECT wh.hourly_wage FROM public.wage_history wh
               WHERE wh.user_id = g.user_id AND wh.effective_date <= _date AND wh.hourly_wage IS NOT NULL
               ORDER BY wh.effective_date DESC, wh.created_at DESC, wh.id DESC LIMIT 1),
             (SELECT pr.hourly_wage FROM public.profiles pr WHERE pr.id = g.user_id)
           ) AS raw_wage
      FROM g
  ), r AS (SELECT * FROM public._labor_ot_rule(_location_id, _date))
  SELECT w.user_id,
         greatest(w.worked - w.unpaid, 0) / 3600,
         w.unpaid / 3600,
         w.raw_wage,
         (greatest(w.worked - w.unpaid, 0) / 3600) * w.raw_wage,
         w.raw_wage IS NULL,
         w.open_shift,
         w.unc,
         CASE WHEN r.active THEN sp.ot ELSE 0 END,
         CASE WHEN r.active THEN sp.dt ELSE 0 END,
         CASE WHEN r.active THEN coalesce((sp.ot * (r.ot_mult - 1) + sp.dt * (r.dt_mult - 1)) * w.raw_wage, 0) ELSE 0 END
    FROM w CROSS JOIN r
    CROSS JOIN LATERAL public._labor_ot_span(0, greatest(w.worked - w.unpaid, 0) / 3600, r.ot_thr, r.dt_thr) sp
$function$

;
CREATE OR REPLACE FUNCTION public.labor_day_totals(_location_id uuid, _date date, _live boolean)
 RETURNS TABLE(hours numeric, cost numeric, wage_missing_count integer, open_shift_count integer, unclosed_break_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT round(coalesce(sum(u.paid_hours), 0), 4),
         round(coalesce(sum(u.cost + u.premium_cost), 0), 2),
         (count(*) FILTER (WHERE u.wage_missing AND u.paid_hours > 0))::int,
         (count(*) FILTER (WHERE u.open_shift))::int,
         coalesce(sum(u.unclosed_break_count), 0)::int
    FROM public.labor_day_user_totals(_location_id, _date, _live) u
$function$

;
CREATE OR REPLACE FUNCTION public.labor_week_pay(_shifts jsonb, _rules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  r jsonb := CASE WHEN jsonb_typeof(_rules) = 'object' THEN _rules END;
  v_ot numeric := coalesce((r->>'daily_overtime_threshold')::numeric, 0);
  v_dt numeric := coalesce((r->>'daily_double_time_threshold')::numeric, 0);
  v_otm numeric := coalesce((r->>'overtime_multiplier')::numeric, 1.5);
  v_dtm numeric := coalesce((r->>'double_time_multiplier')::numeric, 2);
  v_w numeric := coalesce((r->>'weekly_overtime_threshold')::numeric, 0);
  v_maxw numeric := coalesce((r->>'daily_ot_max_wage')::numeric, 0);
  v_7 boolean := coalesce((r->>'seventh_day_rule')::boolean, false);
  u record; d record;
  v_n int; v_worked_days int; v_i int; v_cum numeric; v_wh numeric;
  v_reg numeric; v_o numeric; v_d numeric; v_wot numeric; v_cost numeric; v_avail numeric; v_is7 boolean;
  v_pdays jsonb; v_people jsonb := '[]'::jsonb; v_tot_h numeric := 0; v_tot_c numeric := 0;
  v_day jsonb := '{}'::jsonb;
BEGIN
  FOR u IN
    SELECT DISTINCT x->>'user_id' AS uid
    FROM jsonb_array_elements(coalesce(_shifts, '[]'::jsonb)) x
    WHERE nullif(x->>'user_id', '') IS NOT NULL
      AND NOT coalesce((x->>'is_time_off')::boolean, false) AND NOT coalesce((x->>'is_phantom')::boolean, false)
    ORDER BY 1
  LOOP
    WITH sh AS (
      SELECT (x->>'shift_date')::date AS dt,
        public.scheduled_paid_hours((x->>'start_time')::time, (x->>'end_time')::time, r) AS paid
      FROM jsonb_array_elements(_shifts) x
      WHERE x->>'user_id' = u.uid
        AND NOT coalesce((x->>'is_time_off')::boolean, false) AND NOT coalesce((x->>'is_phantom')::boolean, false)
    ), dd AS (SELECT dt, sum(paid) AS h FROM sh GROUP BY dt)
    SELECT count(*), count(*) FILTER (WHERE h > 0) INTO v_n, v_worked_days FROM dd;

    v_i := 0; v_cum := 0; v_wh := 0; v_pdays := '[]'::jsonb;
    FOR d IN
      WITH sh AS (
        SELECT (x->>'shift_date')::date AS dt,
          public.scheduled_paid_hours((x->>'start_time')::time, (x->>'end_time')::time, r) AS paid,
          coalesce((x->>'wage')::numeric, 15) AS wage
        FROM jsonb_array_elements(_shifts) x
        WHERE x->>'user_id' = u.uid
          AND NOT coalesce((x->>'is_time_off')::boolean, false) AND NOT coalesce((x->>'is_phantom')::boolean, false)
      )
      SELECT dt, sum(paid) AS h, max(wage) AS wage FROM sh GROUP BY dt ORDER BY dt
    LOOP
      v_i := v_i + 1;
      v_reg := d.h; v_o := 0; v_d := 0;
      v_is7 := v_7 AND v_worked_days = 7 AND v_i = v_n;
      IF v_is7 THEN
        v_reg := 0; v_o := least(d.h, 8); v_d := greatest(d.h - 8, 0);
      ELSIF v_ot > 0 AND NOT (v_maxw > 0 AND d.wage >= v_maxw) THEN
        v_reg := least(d.h, v_ot);
        v_d := CASE WHEN v_dt > 0 THEN greatest(d.h - v_dt, 0) ELSE 0 END;
        v_o := d.h - v_reg - v_d;
      END IF;
      v_wot := 0;
      IF v_w > 0 THEN
        v_avail := greatest(v_w - v_cum, 0);
        v_cum := v_cum + v_reg;
        v_wot := greatest(v_reg - v_avail, 0);
        v_reg := v_reg - v_wot;
      END IF;

      v_cost := (v_reg + (v_o + v_wot) * v_otm + v_d * v_dtm) * d.wage;
      v_pdays := v_pdays || jsonb_build_object('date', d.dt, 'hours', round(d.h, 4), 'regular', round(v_reg, 4),
        'ot', round(v_o, 4), 'dt', round(v_d, 4), 'weekly_ot', round(v_wot, 4), 'seventh_day', v_is7,
        'meal_premium', 0, 'cost', round(v_cost, 4));
      v_day := jsonb_set(v_day, ARRAY[d.dt::text], jsonb_build_object(
        'hours', coalesce((v_day->d.dt::text->>'hours')::numeric, 0) + d.h,
        'cost', coalesce((v_day->d.dt::text->>'cost')::numeric, 0) + v_cost));
      v_wh := v_wh + d.h; v_tot_h := v_tot_h + d.h; v_tot_c := v_tot_c + v_cost;
    END LOOP;
    v_people := v_people || jsonb_build_object('user_id', u.uid, 'week_hours', round(v_wh, 4), 'days', v_pdays);
  END LOOP;

  RETURN jsonb_build_object(
    'total_hours', round(v_tot_h, 4), 'total_cost', round(v_tot_c, 4),
    'days', coalesce((SELECT jsonb_agg(jsonb_build_object('date', k, 'hours', round((v->>'hours')::numeric, 4),
               'cost', round((v->>'cost')::numeric, 4)) ORDER BY k) FROM jsonb_each(v_day) AS e(k, v)), '[]'::jsonb),
    'people', v_people);
END $function$

;
