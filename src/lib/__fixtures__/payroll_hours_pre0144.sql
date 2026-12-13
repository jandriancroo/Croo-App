-- public.payroll_hours: live definition = supabase/migrations/20260928053019 + 20260928053055 (VOLATILE)
-- + 20260928054213 (wage_missing := wage IS NULL). Nothing after that changed it. Test fixture + 0144 undo source.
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
