-- Undo 0169_six_digit_pin_cutover: restores the previous _punch_pin_lookup and
-- tablet_session_check_code verbatim (as live on Dec 20, 2026), which match the
-- 4-digit PIN in profiles.employee_pin. Saved only; run only for a rollback.
-- profiles.employee_pin, pin_pending and pin_pending_plaintext are never changed
-- by 0169, so after this undo the 4-digit PINs work again immediately.
-- The app also needs the previous 4-digit keypad build (republish the prior build)
-- because the 6-digit keypad only submits 6 digits.

CREATE OR REPLACE FUNCTION public._punch_pin_lookup(_pin text, _log boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_dev_max   constant integer  := 5;
  c_dev_win   constant interval := interval '5 minutes';
  c_dev_lock  constant interval := interval '2 minutes';
  c_loc_max   constant integer  := 10;
  c_loc_win   constant interval := interval '5 minutes';
  c_loc_lock  constant interval := interval '3 minutes';
  v_uid   uuid := auth.uid();
  v_now   timestamptz := clock_timestamp();
  v_dev_id uuid;
  v_loc   uuid;
  v_until timestamptz;
  v_mid   uuid;
  v_mname text;
  v_mphoto text;
  v_cnt   integer;
  v_tz    text;
  v_ids   uuid[] := '{}';
  v_names text[] := '{}';
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'not_paired');
  END IF;

  SELECT d.id, d.location_id INTO v_dev_id, v_loc
  FROM public.punch_clock_devices d
  WHERE d.auth_user_id = v_uid AND d.revoked_at IS NULL
  ORDER BY d.paired_at DESC NULLS LAST
  LIMIT 1;
  IF v_dev_id IS NULL OR v_loc IS NULL THEN
    RETURN jsonb_build_object('status', 'not_paired');
  END IF;

  -- Locked out? Do not even look at the PIN.
  SELECT max(l.locked_until) INTO v_until
  FROM public.punch_pin_lockouts l
  WHERE ((l.scope = 'device' AND l.scope_id = v_dev_id) OR (l.scope = 'location' AND l.scope_id = v_loc))
    AND l.locked_until > v_now;
  IF v_until IS NOT NULL THEN
    IF _log THEN
      INSERT INTO public.punch_clock_attempts (location_id, pin_entered, success, attempt_time)
      VALUES (v_loc, NULL, false, v_now);
    END IF;
    RETURN jsonb_build_object('status', 'locked',
      'retry_after_seconds', greatest(1, ceil(extract(epoch FROM (v_until - v_now))))::int);
  END IF;

  IF _pin IS NOT NULL AND _pin ~ '^[0-9]{4,6}$' THEN
    SELECT p.id, p.full_name, p.profile_photo_url INTO v_mid, v_mname, v_mphoto
    FROM public.profiles p
    WHERE p.employee_pin = _pin
      AND p.is_active = true
      AND EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = p.id AND ul.location_id = v_loc)
    LIMIT 1;
  END IF;

  IF v_mid IS NOT NULL THEN
    DELETE FROM public.punch_pin_lockouts WHERE scope = 'device' AND scope_id = v_dev_id;
    IF _log THEN
      INSERT INTO public.punch_clock_attempts (location_id, pin_entered, success, matched_user_id, attempt_time)
      VALUES (v_loc, NULL, true, v_mid, v_now);
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'id', v_mid,
      'full_name', v_mname, 'profile_photo_url', v_mphoto);
  END IF;

  -- Miss: count it per device and per store (atomic upserts).
  INSERT INTO public.punch_pin_lockouts AS l (scope, scope_id, window_start, miss_count, updated_at)
  VALUES ('device', v_dev_id, v_now, 1, v_now)
  ON CONFLICT (scope, scope_id) DO UPDATE SET
    window_start = CASE WHEN l.window_start <= v_now - c_dev_win THEN v_now ELSE l.window_start END,
    miss_count   = CASE WHEN l.window_start <= v_now - c_dev_win THEN 1 ELSE l.miss_count + 1 END,
    updated_at   = v_now
  RETURNING miss_count INTO v_cnt;
  IF v_cnt >= c_dev_max THEN
    UPDATE public.punch_pin_lockouts
       SET locked_until = v_now + c_dev_lock, miss_count = 0, window_start = v_now
     WHERE scope = 'device' AND scope_id = v_dev_id;
    v_until := v_now + c_dev_lock;
  END IF;

  INSERT INTO public.punch_pin_lockouts AS l (scope, scope_id, window_start, miss_count, updated_at)
  VALUES ('location', v_loc, v_now, 1, v_now)
  ON CONFLICT (scope, scope_id) DO UPDATE SET
    window_start = CASE WHEN l.window_start <= v_now - c_loc_win THEN v_now ELSE l.window_start END,
    miss_count   = CASE WHEN l.window_start <= v_now - c_loc_win THEN 1 ELSE l.miss_count + 1 END,
    updated_at   = v_now
  RETURNING miss_count INTO v_cnt;
  IF v_cnt >= c_loc_max THEN
    UPDATE public.punch_pin_lockouts
       SET locked_until = v_now + c_loc_lock, miss_count = 0, window_start = v_now
     WHERE scope = 'location' AND scope_id = v_loc;
    v_until := greatest(coalesce(v_until, v_now), v_now + c_loc_lock);
  END IF;

  IF _log THEN
    -- Same "who might this be" guess the kiosk used to make, scoped to this store's schedule.
    SELECT coalesce(ls.timezone, 'America/Los_Angeles') INTO v_tz
    FROM public.location_settings ls WHERE ls.location_id = v_loc;
    v_tz := coalesce(v_tz, 'America/Los_Angeles');
    SELECT coalesce(array_agg(g.id), '{}'), coalesce(array_agg(g.name), '{}') INTO v_ids, v_names
    FROM (
      SELECT DISTINCT p.id, coalesce(p.full_name, 'Unknown') AS name
      FROM public.scheduled_shifts s
      JOIN public.schedules sc ON sc.id = s.schedule_id AND sc.location_id = v_loc
      JOIN public.profiles p ON p.id = s.user_id
      WHERE s.shift_date = (v_now AT TIME ZONE v_tz)::date
        AND s.start_time BETWEEN ((v_now AT TIME ZONE v_tz) - interval '2 hours')::time
                             AND ((v_now AT TIME ZONE v_tz) + interval '2 hours')::time
      LIMIT 20
    ) g;
    INSERT INTO public.punch_clock_attempts (location_id, pin_entered, success, guessed_user_ids, guessed_user_names, attempt_time)
    VALUES (v_loc, NULL, false, v_ids, v_names, v_now);
  END IF;

  IF v_until IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'locked',
      'retry_after_seconds', greatest(1, ceil(extract(epoch FROM (v_until - v_now))))::int);
  END IF;
  RETURN jsonb_build_object('status', 'miss');
END;
$function$;

CREATE OR REPLACE FUNCTION public.tablet_session_check_code(_device_id uuid, _code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max   constant integer  := 3;
  c_win   constant interval := interval '5 minutes';
  c_lock  constant interval := interval '1 minute';
  v_now   timestamptz := clock_timestamp();
  v_loc   uuid;
  v_on    boolean;
  v_min   integer;
  v_until timestamptz;
  v_mid   uuid;
  v_cnt   integer;
  v_last  record;
BEGIN
  SELECT d.location_id INTO v_loc
  FROM public.punch_clock_devices d
  WHERE d.id = _device_id AND d.revoked_at IS NULL;
  IF v_loc IS NULL THEN
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome)
    VALUES (_device_id, NULL, v_now, 'not_paired');
    RETURN jsonb_build_object('status', 'not_paired');
  END IF;

  SELECT coalesce(ls.tablet_mode_enabled, false), coalesce(ls.tablet_mode_min_pin_length, 4)
    INTO v_on, v_min
  FROM public.location_settings ls WHERE ls.location_id = v_loc;
  IF NOT coalesce(v_on, false) THEN
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome)
    VALUES (_device_id, v_loc, v_now, 'tablet_mode_off');
    RETURN jsonb_build_object('status', 'tablet_mode_off');
  END IF;
  v_min := coalesce(v_min, 4);

  -- Locked? Do not even look at the code.
  SELECT l.locked_until INTO v_until FROM public.tablet_session_lockouts l
  WHERE l.device_id = _device_id AND l.location_id = v_loc AND l.locked_until > v_now;
  IF v_until IS NOT NULL THEN
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome)
    VALUES (_device_id, v_loc, v_now, 'locked');
    RETURN jsonb_build_object('status', 'locked',
      'retry_after_seconds', greatest(1, ceil(extract(epoch FROM (v_until - v_now))))::int);
  END IF;

  IF _code IS NOT NULL AND _code ~ '^[0-9]{4,6}$' AND length(_code) >= v_min THEN
    SELECT p.id INTO v_mid
    FROM public.profiles p
    WHERE p.employee_pin = _code
      AND p.is_active = true
      AND EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = p.id AND ul.location_id = v_loc)
    LIMIT 1;
  END IF;

  IF v_mid IS NULL THEN
    INSERT INTO public.tablet_session_lockouts AS l (device_id, location_id, window_start, miss_count, updated_at)
    VALUES (_device_id, v_loc, v_now, 1, v_now)
    ON CONFLICT (device_id, location_id) DO UPDATE SET
      window_start = CASE WHEN l.window_start <= v_now - c_win THEN v_now ELSE l.window_start END,
      miss_count   = CASE WHEN l.window_start <= v_now - c_win THEN 1 ELSE l.miss_count + 1 END,
      updated_at   = v_now
    RETURNING miss_count INTO v_cnt;
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome)
    VALUES (_device_id, v_loc, v_now, 'miss');
    IF v_cnt >= c_max THEN
      UPDATE public.tablet_session_lockouts
         SET locked_until = v_now + c_lock, miss_count = 0, window_start = v_now
       WHERE device_id = _device_id AND location_id = v_loc;
      RETURN jsonb_build_object('status', 'locked', 'retry_after_seconds', 60);
    END IF;
    RETURN jsonb_build_object('status', 'miss');
  END IF;

  DELETE FROM public.tablet_session_lockouts WHERE device_id = _device_id AND location_id = v_loc;

  -- Jordan (Dec 14, 2026): every role may open the app. Only tablet (device) logins stay refused.
  IF EXISTS (SELECT 1 FROM public.punch_clock_devices d WHERE d.auth_user_id = v_mid) THEN
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome, matched_user_id)
    VALUES (_device_id, v_loc, v_now, 'role_not_allowed', v_mid);
    RETURN jsonb_build_object('status', 'role_not_allowed');
  END IF;

  -- Currently clocked in AT THIS STORE: latest punch (16 h lookback, same as the punch screen)
  -- is clock_in or break_end, at this store.
  SELECT tp.punch_type, tp.location_id INTO v_last
  FROM public.time_punches tp
  WHERE tp.user_id = v_mid AND tp.punch_time >= v_now - interval '16 hours' AND tp.punch_time <= v_now + interval '5 minutes'
  ORDER BY tp.punch_time DESC
  LIMIT 1;
  IF v_last IS NULL OR v_last.punch_type NOT IN ('clock_in', 'break_end') OR v_last.location_id IS DISTINCT FROM v_loc THEN
    INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome, matched_user_id)
    VALUES (_device_id, v_loc, v_now, 'not_clocked_in', v_mid);
    RETURN jsonb_build_object('status', 'not_clocked_in');
  END IF;

  INSERT INTO public.tablet_session_attempts (device_id, location_id, attempted_at, outcome, matched_user_id)
  VALUES (_device_id, v_loc, v_now, 'ok', v_mid);
  RETURN jsonb_build_object('status', 'ok', 'user_id', v_mid, 'location_id', v_loc);
END
$function$;
