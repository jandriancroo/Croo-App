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
