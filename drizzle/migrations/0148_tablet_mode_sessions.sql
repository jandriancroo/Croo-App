-- Shared tablet mode, part 2: "Open app" sessions from the punch clock (Jordan named this ship on the
-- Dec 13, 2026 9:26 PM call). Needs 0147_tablet_mode_toggle. Written by Ryan (Grok Bot) directly in git.
--
-- ADDITIVE ONLY. What this adds:
--   * tablet_sessions: every app session opened from a punch clock tablet (user, store, device, auth
--     session id, expiry, end time + reason). auth.sessions.not_after is set to the expiry, so the
--     refresh token stops working server-side at the expiry even if the tablet never says goodbye.
--   * tablet_session_attempts: every Open app check with device, store, time and outcome. NEVER the code.
--   * tablet_session_lockouts: 3 wrong codes in 5 minutes per device + store => locked 1 minute.
--   * service_role-only functions used by the tablet-session-service edge function:
--       tablet_session_check_code, tablet_session_record, tablet_session_end, tablet_sessions_expire.
--   * pg_cron job tablet-sessions-expire (every minute) revokes expired tablet sessions.
--
-- What it does NOT change: time_punches, punch_clock_device_lookup_pin / _punch_pin_lookup,
-- punch_pin_lockouts, punch_clock_attempts, labor_rules, any existing RLS policy, profiles PIN columns.
-- It only READS time_punches (latest punch) and profiles.employee_pin (store-scoped match) inside
-- tablet_session_check_code. The only auth change is on the tablet-minted session's own auth.sessions
-- row (not_after, delete on end); the employee's other sessions (their phone) are never touched.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0148_tablet_mode_sessions.down.sql

-- 1. Tables ------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tablet_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  location_id uuid NOT NULL,
  device_id uuid NOT NULL,
  auth_session_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  end_reason text
);
CREATE INDEX IF NOT EXISTS tablet_sessions_open_device_idx ON public.tablet_sessions (device_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS tablet_sessions_open_expiry_idx ON public.tablet_sessions (expires_at) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS public.tablet_session_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid,
  location_id uuid,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL,
  matched_user_id uuid
);
CREATE INDEX IF NOT EXISTS tablet_session_attempts_device_idx ON public.tablet_session_attempts (device_id, attempted_at DESC);

CREATE TABLE IF NOT EXISTS public.tablet_session_lockouts (
  device_id uuid NOT NULL,
  location_id uuid NOT NULL,
  window_start timestamptz NOT NULL DEFAULT now(),
  miss_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, location_id)
);

ALTER TABLE public.tablet_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tablet_session_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tablet_session_lockouts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tablet_sessions, public.tablet_session_attempts, public.tablet_session_lockouts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tablet_sessions, public.tablet_session_attempts TO authenticated;
GRANT ALL ON public.tablet_sessions, public.tablet_session_attempts, public.tablet_session_lockouts TO service_role;

DROP POLICY IF EXISTS "Tablet mode admins read attempts" ON public.tablet_session_attempts;
CREATE POLICY "Tablet mode admins read attempts" ON public.tablet_session_attempts
  FOR SELECT TO authenticated USING (public.can_manage_tablet_mode(location_id));
DROP POLICY IF EXISTS "Own or admin read tablet sessions" ON public.tablet_sessions;
CREATE POLICY "Own or admin read tablet sessions" ON public.tablet_sessions
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.can_manage_tablet_mode(location_id));

-- 2. Open app: code check (service_role only; the edge function verifies the tablet first) ----------
-- Returns {status: ok|miss|locked|tablet_mode_off|not_paired|role_not_allowed|not_clocked_in|bad_format}.
-- The code is never stored, logged or returned.
CREATE OR REPLACE FUNCTION public.tablet_session_check_code(_device_id uuid, _code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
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

  -- Never open a session for admins / owners / tablets: only the employee's normal role.
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_mid
               AND ur.role::text IN ('admin', 'org_admin', 'fbc', 'brand_admin', 'super_admin'))
     OR EXISTS (SELECT 1 FROM public.organization_members om WHERE om.user_id = v_mid AND om.org_role = 'admin')
     OR EXISTS (SELECT 1 FROM public.punch_clock_devices d WHERE d.auth_user_id = v_mid) THEN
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
$fn$;
REVOKE ALL ON FUNCTION public.tablet_session_check_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tablet_session_check_code(uuid, text) TO service_role;

-- 3. Session bookkeeping (service_role only) --------------------------------------------------------
CREATE OR REPLACE FUNCTION public._tablet_session_revoke_auth(_auth_session_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  IF _auth_session_id IS NULL THEN RETURN; END IF;
  -- Deleting the auth session also deletes its refresh tokens (FK ON DELETE CASCADE).
  DELETE FROM auth.sessions WHERE id = _auth_session_id;
END
$fn$;
REVOKE ALL ON FUNCTION public._tablet_session_revoke_auth(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tablet_session_revoke_auth(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.tablet_session_record(
  _device_id uuid, _user_id uuid, _location_id uuid, _auth_session_id uuid, _ttl_seconds integer DEFAULT 1800)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_exp timestamptz := now() + make_interval(secs => least(greatest(coalesce(_ttl_seconds, 1800), 60), 3600));
  v_id uuid;
  r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.punch_clock_devices d
                 WHERE d.id = _device_id AND d.revoked_at IS NULL AND d.location_id = _location_id) THEN
    RAISE EXCEPTION 'Tablet is not paired to this store' USING ERRCODE = '42501';
  END IF;
  -- One employee session per tablet: any earlier open one is ended and revoked.
  FOR r IN SELECT id, auth_session_id FROM public.tablet_sessions
           WHERE device_id = _device_id AND ended_at IS NULL FOR UPDATE LOOP
    PERFORM public._tablet_session_revoke_auth(r.auth_session_id);
    UPDATE public.tablet_sessions SET ended_at = now(), end_reason = 'replaced' WHERE id = r.id;
  END LOOP;
  INSERT INTO public.tablet_sessions (user_id, location_id, device_id, auth_session_id, expires_at)
  VALUES (_user_id, _location_id, _device_id, _auth_session_id, v_exp)
  RETURNING id INTO v_id;
  IF _auth_session_id IS NOT NULL THEN
    UPDATE auth.sessions SET not_after = v_exp WHERE id = _auth_session_id AND user_id = _user_id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'expires_at', v_exp);
END
$fn$;
REVOKE ALL ON FUNCTION public.tablet_session_record(uuid, uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tablet_session_record(uuid, uuid, uuid, uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.tablet_session_end(_tablet_session_id uuid, _user_id uuid, _reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_auth uuid;
  v_found boolean := false;
BEGIN
  UPDATE public.tablet_sessions
     SET ended_at = now(),
         end_reason = CASE WHEN _reason IN ('idle', 'exit', 'manual', 'expired', 'signed_out') THEN _reason ELSE 'signed_out' END
   WHERE id = _tablet_session_id AND user_id = _user_id AND ended_at IS NULL
  RETURNING auth_session_id, true INTO v_auth, v_found;
  IF coalesce(v_found, false) THEN
    PERFORM public._tablet_session_revoke_auth(v_auth);
  END IF;
  RETURN coalesce(v_found, false);
END
$fn$;
REVOKE ALL ON FUNCTION public.tablet_session_end(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tablet_session_end(uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.tablet_sessions_expire()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT id, auth_session_id FROM public.tablet_sessions
           WHERE ended_at IS NULL AND expires_at <= now() FOR UPDATE SKIP LOCKED LOOP
    PERFORM public._tablet_session_revoke_auth(r.auth_session_id);
    UPDATE public.tablet_sessions SET ended_at = now(), end_reason = 'expired' WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END
$fn$;
REVOKE ALL ON FUNCTION public.tablet_sessions_expire() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tablet_sessions_expire() TO service_role;

-- 4. Expiry sweep every minute (only where pg_cron exists) ------------------------------------------
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'tablet-sessions-expire';
    PERFORM cron.schedule('tablet-sessions-expire', '* * * * *', 'SELECT public.tablet_sessions_expire()');
  END IF;
END
$do$;

COMMENT ON TABLE public.tablet_sessions IS 'App sessions opened from a punch clock tablet (Tablet mode, 0148). Server-revoked on idle / exit / logout / expiry.';
COMMENT ON TABLE public.tablet_session_attempts IS 'Tablet mode Open app checks: device, store, time, outcome. Never the code (0148).';
