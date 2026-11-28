-- Google reviews refresh window: each store's own local business hours.
CREATE OR REPLACE FUNCTION public._location_in_review_window(_location_id uuid, _now timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tz text;
  v_local timestamp;
  v_dow int;
  v_hour int;
  v_open int;
  v_close int;
  v_closed boolean;
  v_found boolean := false;
  v_s_open time;
  v_s_close time;
BEGIN
  SELECT ls.timezone, ls.hours_open, ls.hours_close INTO v_tz, v_s_open, v_s_close
  FROM public.location_settings ls WHERE ls.location_id = _location_id LIMIT 1;
  IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
    v_tz := 'America/New_York';
  END IF;
  v_local := _now AT TIME ZONE v_tz;
  v_dow := extract(dow FROM v_local)::int;
  v_hour := extract(hour FROM v_local)::int;

  SELECT lh.is_closed, extract(hour FROM lh.open_time)::int, extract(hour FROM lh.close_time)::int, true
    INTO v_closed, v_open, v_close, v_found
  FROM public.location_hours lh
  WHERE lh.location_id = _location_id AND lh.day_of_week = v_dow
  LIMIT 1;

  IF v_found THEN
    IF coalesce(v_closed, false) THEN RETURN false; END IF;
  ELSIF v_s_open IS NOT NULL AND v_s_close IS NOT NULL THEN
    v_open := extract(hour FROM v_s_open)::int;
    v_close := extract(hour FROM v_s_close)::int;
  END IF;
  v_open := coalesce(v_open, 8);
  v_close := coalesce(v_close, 22);

  IF v_close < v_open THEN
    RETURN v_hour >= v_open OR v_hour <= v_close;
  END IF;
  RETURN v_hour BETWEEN v_open AND v_close;
END;
$$;
REVOKE ALL ON FUNCTION public._location_in_review_window(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._location_in_review_window(uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public._google_reviews_refresh_due(_now timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.location_google_reviews g
    WHERE g.active AND public._location_in_review_window(g.location_id, _now)
  );
$$;
REVOKE EXECUTE ON FUNCTION public._google_reviews_refresh_due(timestamptz) FROM PUBLIC, anon, authenticated;