-- 0135_six_digit_pin_admin_tools
-- Jordan, Dec 8 2026 10:43-10:46 PM PT: 6-digit PIN eye / edit / generate, database-wide uniqueness,
-- store-add collision check, wipe PINs on permanent delete. Tablet flow and 4-digit behavior unchanged:
-- _punch_pin_lookup, punch_clock_device_lookup_pin, punch_clock_set_six_digit_pin, admin_get_employee_pin,
-- generate_unique_pin, assign_employee_pin and validate_6_digit_pin are NOT redefined here.
-- Undo: SHARED_WORKSPACE/undo/0135_six_digit_pin_admin_tools.down.sql

-- 1) Access log for 6-digit reveals (never stores the PIN).
CREATE TABLE IF NOT EXISTS public.pin_reveal_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('revealed','not_viewable','not_set','denied')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pin_reveal_log_target_idx ON public.pin_reveal_log (target_user_id, created_at DESC);
REVOKE ALL ON public.pin_reveal_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pin_reveal_log TO authenticated;
GRANT ALL ON public.pin_reveal_log TO service_role;
ALTER TABLE public.pin_reveal_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Super admins can view pin reveal log" ON public.pin_reveal_log;
CREATE POLICY "Super admins can view pin reveal log" ON public.pin_reveal_log
  FOR SELECT TO authenticated USING (public.is_super_admin(auth.uid()));

-- 2) Who may view/set someone's 6-digit PIN: super admin, or admin-or-higher (same level as admin_get_employee_pin)
--    who shares a company with the target. Non-super admins can't manage super admins. Deleted people: nobody.
CREATE OR REPLACE FUNCTION public.pin6_can_manage(_caller uuid, _target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _caller IS NOT NULL AND _target IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.profiles t WHERE t.id = _target AND t.deleted_at IS NULL)
    AND (
      public.is_super_admin(_caller)
      OR (
        public.has_role_or_higher(_caller, 'admin')
        AND NOT public.is_super_admin(_target)
        AND EXISTS (
          SELECT 1
          FROM (SELECT l.organization_id AS o FROM public.user_locations ul JOIN public.locations l ON l.id = ul.location_id WHERE ul.user_id = _target
                UNION SELECT om.organization_id FROM public.organization_members om WHERE om.user_id = _target) t
          JOIN (SELECT l.organization_id AS o FROM public.user_locations ul JOIN public.locations l ON l.id = ul.location_id WHERE ul.user_id = _caller
                UNION SELECT om.organization_id FROM public.organization_members om WHERE om.user_id = _caller) c ON c.o = t.o
          WHERE t.o IS NOT NULL
        )
      )
    )
$$;
REVOKE EXECUTE ON FUNCTION public.pin6_can_manage(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pin6_can_manage(uuid, uuid) TO authenticated;

-- 3) The one uniqueness check. Counts every non-deleted person (active AND inactive). Optional _location narrows
--    to people at that store. Readable copies compare directly; hash-only rows compare with crypt (salted bcrypt).
CREATE OR REPLACE FUNCTION public.pin6_is_taken(_pin text, _exclude uuid, _location uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE r record;
BEGIN
  IF _pin IS NULL THEN RETURN false; END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.deleted_at IS NULL AND p.id IS DISTINCT FROM _exclude AND p.pin_pending_plaintext = _pin
      AND (_location IS NULL OR EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = p.id AND ul.location_id = _location))
  ) THEN RETURN true; END IF;
  FOR r IN
    SELECT p.pin_pending AS h FROM public.profiles p
    WHERE p.deleted_at IS NULL AND p.id IS DISTINCT FROM _exclude
      AND p.pin_pending IS NOT NULL AND p.pin_pending_plaintext IS NULL
      AND (_location IS NULL OR EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = p.id AND ul.location_id = _location))
  LOOP
    IF extensions.crypt(_pin, r.h) = r.h THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END $$;
-- Server-only: never callable from the browser (it would be a PIN-guessing oracle).
REVOKE EXECUTE ON FUNCTION public.pin6_is_taken(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 4) Reveal (eye button). Logs every call. No readable copy => 'not_viewable' (nothing invented).
CREATE OR REPLACE FUNCTION public.admin_reveal_six_digit_pin(_target uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_actor uuid := auth.uid(); v_hash text; v_plain text;
BEGIN
  IF v_actor IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'Not authenticated'); END IF;
  IF NOT public.pin6_can_manage(v_actor, _target) THEN
    INSERT INTO public.pin_reveal_log (viewer_id, target_user_id, outcome) VALUES (v_actor, _target, 'denied');
    RETURN jsonb_build_object('success', false, 'error', 'Not authorized');
  END IF;
  SELECT pin_pending, pin_pending_plaintext INTO v_hash, v_plain FROM public.profiles WHERE id = _target;
  IF v_hash IS NULL THEN
    INSERT INTO public.pin_reveal_log (viewer_id, target_user_id, outcome) VALUES (v_actor, _target, 'not_set');
    RETURN jsonb_build_object('success', true, 'status', 'not_set');
  END IF;
  IF v_plain IS NULL THEN
    INSERT INTO public.pin_reveal_log (viewer_id, target_user_id, outcome) VALUES (v_actor, _target, 'not_viewable');
    RETURN jsonb_build_object('success', true, 'status', 'not_viewable');
  END IF;
  INSERT INTO public.pin_reveal_log (viewer_id, target_user_id, outcome) VALUES (v_actor, _target, 'revealed');
  RETURN jsonb_build_object('success', true, 'status', 'revealed', 'pin', v_plain);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_reveal_six_digit_pin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reveal_six_digit_pin(uuid) TO authenticated;

-- 5) Generate: random (crypto) 6-digit PIN that passes validate_6_digit_pin and is free database-wide.
--    Nothing is reserved; the save re-checks.
CREATE OR REPLACE FUNCTION public.admin_generate_six_digit_pin(_target uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_actor uuid := auth.uid(); c text; i int;
BEGIN
  IF v_actor IS NULL OR NOT public.pin6_can_manage(v_actor, _target) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authorized');
  END IF;
  FOR i IN 1..25 LOOP
    c := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    IF public.validate_6_digit_pin(c) IS NULL AND NOT public.pin6_is_taken(c, _target) THEN
      RETURN jsonb_build_object('success', true, 'pin', c);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('success', false, 'error', 'Could not find a free PIN. Try again.');
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_generate_six_digit_pin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_generate_six_digit_pin(uuid) TO authenticated;

-- 6) Save from the Employee profile Edit / Generate (scoped admins). Same storage as admin_set_pending_punch_pin.
CREATE OR REPLACE FUNCTION public.admin_save_six_digit_pin(_target uuid, _pin text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_actor uuid := auth.uid(); v_err text; v_hash text; v_n int;
BEGIN
  IF v_actor IS NULL OR NOT public.pin6_can_manage(v_actor, _target) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authorized');
  END IF;
  v_err := public.validate_6_digit_pin(_pin);
  IF v_err IS NOT NULL THEN RETURN jsonb_build_object('success', false, 'error', v_err); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pin6_save'));
  IF public.pin6_is_taken(_pin, _target) THEN
    RETURN jsonb_build_object('success', false, 'error', 'That PIN is already in use. Pick or generate a different one.');
  END IF;
  v_hash := extensions.crypt(_pin, extensions.gen_salt('bf', 10));
  UPDATE public.profiles
     SET pin_pending = v_hash, pin_pending_plaintext = _pin, pin_pending_set_at = now(), pin_pending_set_by = v_actor
   WHERE id = _target AND deleted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RETURN jsonb_build_object('success', false, 'error', 'Not found'); END IF;
  INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action) VALUES (_target, v_actor, 'admin_edit_six_digit');
  RETURN jsonb_build_object('success', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_save_six_digit_pin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_six_digit_pin(uuid, text) TO authenticated;

-- 7) Store-add collision check (any user_locations insert: Location Access save, invites, tools).
--    Blocks when this person's 6-digit PIN equals a non-deleted person's (active or inactive) at that store.
--    Known gap: when BOTH people only have a salted hash (no readable copy), the pair can't be compared and the add is allowed.
CREATE OR REPLACE FUNCTION public.pin6_guard_store_add()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE v_hash text; v_plain text; v_del timestamptz; r record; v_hit boolean := false;
BEGIN
  SELECT pin_pending, pin_pending_plaintext, deleted_at INTO v_hash, v_plain, v_del FROM public.profiles WHERE id = NEW.user_id;
  IF v_hash IS NULL OR v_del IS NOT NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = NEW.user_id AND location_id = NEW.location_id) THEN RETURN NEW; END IF;
  IF v_plain IS NOT NULL THEN
    v_hit := public.pin6_is_taken(v_plain, NEW.user_id, NEW.location_id);
  ELSE
    FOR r IN
      SELECT DISTINCT p.pin_pending_plaintext AS pl FROM public.profiles p
      JOIN public.user_locations ul ON ul.user_id = p.id AND ul.location_id = NEW.location_id
      WHERE p.id <> NEW.user_id AND p.deleted_at IS NULL AND p.pin_pending_plaintext IS NOT NULL
    LOOP
      IF extensions.crypt(r.pl, v_hash) = v_hash THEN v_hit := true; EXIT; END IF;
    END LOOP;
  END IF;
  IF v_hit THEN
    RAISE EXCEPTION 'Can''t add this store: this person''s 6-digit punch PIN matches someone already at that store. Give them a new 6-digit PIN first, then add the store.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.pin6_guard_store_add() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_pin6_guard_store_add ON public.user_locations;
CREATE TRIGGER trg_pin6_guard_store_add BEFORE INSERT ON public.user_locations
  FOR EACH ROW EXECUTE FUNCTION public.pin6_guard_store_add();

-- 8) Existing setters now use the shared check; readable copy goes to self only; delete wipes PINs.

CREATE OR REPLACE FUNCTION public.set_pending_punch_pin(p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_err text;
  v_hash text;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  v_err := public.validate_6_digit_pin(p_pin);
  IF v_err IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', v_err);
  END IF;

  -- 0135: rate limit duplicate rejections, then the shared database-wide check.
  IF (SELECT count(*) FROM public.pin_pending_audit a WHERE a.actor_user_id = v_user
        AND a.action = 'self_set_rejected_duplicate' AND a.created_at > now() - interval '15 minutes') >= 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Too many tries. Wait 15 minutes and try again.');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pin6_save'));
  IF public.pin6_is_taken(p_pin, v_user) THEN
    INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action)
    VALUES (v_user, v_user, 'self_set_rejected_duplicate');
    RETURN jsonb_build_object('success', false, 'error', 'That PIN isn''t available. Pick a different one.');
  END IF;

  v_hash := extensions.crypt(p_pin, extensions.gen_salt('bf', 10));

  UPDATE public.profiles
  SET pin_pending = v_hash,
      pin_pending_plaintext = p_pin,
      pin_pending_set_at = now(),
      pin_pending_set_by = v_user
  WHERE id = v_user;

  INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action)
  VALUES (v_user, v_user, 'self_set');

  RETURN jsonb_build_object('success', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_pending_punch_pin(p_target_user_id uuid, p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_err text;
  v_hash text;
BEGIN
  IF v_actor IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF NOT public.has_role_or_higher(v_actor, 'super_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authorized');
  END IF;

  v_err := public.validate_6_digit_pin(p_pin);
  IF v_err IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', v_err);
  END IF;

  -- 0135: shared database-wide uniqueness check (inactive count as taken, deleted don't).
  PERFORM pg_advisory_xact_lock(hashtext('pin6_save'));
  IF public.pin6_is_taken(p_pin, p_target_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'That PIN is already in use. Pick or generate a different one.');
  END IF;

  v_hash := extensions.crypt(p_pin, extensions.gen_salt('bf', 10));

  UPDATE public.profiles
  SET pin_pending = v_hash,
      pin_pending_plaintext = p_pin,
      pin_pending_set_at = now(),
      pin_pending_set_by = v_actor
  WHERE id = p_target_user_id;

  INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action)
  VALUES (p_target_user_id, v_actor, 'admin_set_on_behalf');

  RETURN jsonb_build_object('success', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_punch_pin_for_user(_user_id uuid)
 RETURNS TABLE(pin_pending text, pin_pending_plaintext text, pin_pending_set_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  IF auth.uid() <> _user_id AND NOT public.has_role_or_higher(auth.uid(), 'admin') THEN
    RETURN;
  END IF;
  -- 0135: the readable copy goes only to the person themself; admins use admin_reveal_six_digit_pin (scoped + logged).
  RETURN QUERY
  SELECT p.pin_pending,
         CASE WHEN auth.uid() = _user_id THEN p.pin_pending_plaintext ELSE NULL END,
         p.pin_pending_set_at
  FROM public.profiles p WHERE p.id = _user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.perm_delete_employee(_caller uuid, _target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  p public.profiles%ROWTYPE;
  v_orgs uuid[];
  v_audit uuid := gen_random_uuid();
  v_counts jsonb := '{}'::jsonb;
  v_n int;
  t record;
BEGIN
  IF _caller IS NULL OR _target IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403'; END IF;
  IF _caller = _target THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403'; END IF;

  SELECT array_agg(DISTINCT o) INTO v_orgs FROM (
    SELECT organization_id o FROM public.organization_members WHERE user_id = _target
    UNION SELECT l.organization_id FROM public.user_locations ul JOIN public.locations l ON l.id = ul.location_id WHERE ul.user_id = _target
  ) s WHERE o IS NOT NULL;

  IF NOT public.is_super_admin(_caller) THEN
    IF v_orgs IS NULL OR EXISTS (SELECT 1 FROM unnest(v_orgs) o WHERE NOT public.is_org_admin(_caller, o)) THEN
      RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403';
    END IF;
  END IF;
  IF public.is_super_admin(_target)
     OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _target AND role IN ('super_admin','org_admin'))
     OR EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = _target AND org_role = 'admin') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403';
  END IF;
  IF EXISTS (SELECT 1 FROM public.punch_clock_devices WHERE auth_user_id = _target) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PD403';
  END IF;
  IF p.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This person was already deleted' USING ERRCODE = 'PD409'; END IF;
  IF p.is_active IS DISTINCT FROM false THEN RAISE EXCEPTION 'Deactivate this person first' USING ERRCODE = 'PD409'; END IF;
  IF EXISTS (SELECT 1 FROM public.time_punches ci WHERE ci.user_id = _target AND ci.punch_type = 'clock_in'
             AND NOT EXISTS (SELECT 1 FROM public.time_punches co WHERE co.user_id = _target AND co.punch_type = 'clock_out' AND co.punch_time > ci.punch_time)) THEN
    RAISE EXCEPTION 'This person still has an open clock-in' USING ERRCODE = 'PD409';
  END IF;

  -- Future shifts (store-local today onward) that no clock record points at.
  CREATE TEMP TABLE _pd_future ON COMMIT DROP AS
    SELECT ss.id FROM public.scheduled_shifts ss JOIN public.schedules sc ON sc.id = ss.schedule_id
    WHERE ss.user_id = _target AND ss.shift_date >= public._location_business_date(sc.location_id)
      AND NOT EXISTS (SELECT 1 FROM public.time_punches tp WHERE tp.shift_id = ss.id);
  IF EXISTS (SELECT 1 FROM public.shift_offers so WHERE so.shift_id IN (SELECT id FROM _pd_future)) THEN
    RAISE EXCEPTION 'Cancel this person''s open shift offers first' USING ERRCODE = 'PD409';
  END IF;

  INSERT INTO backup_permdelete_20261208.perm_delete_audit(id, caller_id, target_id) VALUES (v_audit, _caller, _target);
  INSERT INTO backup_permdelete_20261208.perm_delete_rows(audit_id, source_table, row_data, deleted_by)
    VALUES (v_audit, 'profiles', to_jsonb(p) - 'employee_pin' - 'pin_pending' - 'pin_pending_plaintext' - 'pin_pending_set_at' - 'pin_pending_set_by', _caller);

  INSERT INTO backup_permdelete_20261208.perm_delete_rows(audit_id, source_table, row_data, deleted_by)
    SELECT v_audit, 'shift_reminder_log', to_jsonb(r), _caller FROM public.shift_reminder_log r WHERE r.shift_id IN (SELECT id FROM _pd_future);
  INSERT INTO backup_permdelete_20261208.perm_delete_rows(audit_id, source_table, row_data, deleted_by)
    SELECT v_audit, 'scheduled_shifts', to_jsonb(s), _caller FROM public.scheduled_shifts s WHERE s.id IN (SELECT id FROM _pd_future);
  DELETE FROM public.scheduled_shifts WHERE id IN (SELECT id FROM _pd_future);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('scheduled_shifts', v_n);

  FOR t IN SELECT * FROM (VALUES ('user_locations'),('user_roles'),('organization_members'),('brand_members'),
      ('push_notification_tokens'),('notification_preferences'),('user_notification_settings'),('user_dashboard_sections'),
      ('user_schedule_preferences'),('availability_requests'),('certifications'),('game_high_scores'),('theo_read_state'),
      ('croo_ai_briefing_reads')) v(tbl)
  LOOP
    EXECUTE format('INSERT INTO backup_permdelete_20261208.perm_delete_rows(audit_id, source_table, row_data, deleted_by)
      SELECT $1, %L, to_jsonb(x), $2 FROM public.%I x WHERE x.user_id = $3', t.tbl, t.tbl) USING v_audit, _caller, _target;
    EXECUTE format('DELETE FROM public.%I WHERE user_id = $1', t.tbl) USING _target;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_counts := v_counts || jsonb_build_object(t.tbl, v_n);
  END LOOP;

  -- toast_employee_mappings is deliberately NOT changed: clearing croo_user_id fires sync_toast_mapping_to_shifts,
  -- which unlinks past Toast shifts (labor attribution). Left for Jordan/Ryan to decide.

  UPDATE public.profiles SET former_name = p.full_name, full_name = 'Former employee', nickname = NULL,
    email = 'former-' || _target::text || '@deleted.invalid', phone_number = NULL, birthday = NULL,
    profile_photo_url = NULL, weekly_availability = NULL, ui_prefs = '{}'::jsonb, app_version = NULL,
    deleted_at = now(), deleted_by = _caller,
    -- 0135: free both punch PINs in the same transaction (punch history untouched).
    employee_pin = NULL, pin_pending = NULL, pin_pending_plaintext = NULL,
    pin_pending_set_at = NULL, pin_pending_set_by = NULL
  WHERE id = _target;
  INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action)
  VALUES (_target, _caller, 'pins_wiped_on_delete');

  BEGIN
    DELETE FROM auth.refresh_tokens WHERE user_id::uuid = _target;
    DELETE FROM auth.sessions WHERE user_id = _target;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'perm_delete_employee session revoke failed for %: %', _target, SQLERRM;
  END;

  UPDATE backup_permdelete_20261208.perm_delete_audit SET row_counts = v_counts WHERE id = v_audit;
  RETURN jsonb_build_object('audit_id', v_audit, 'row_counts', v_counts, 'photo_url', p.profile_photo_url);
END $function$;

CREATE OR REPLACE FUNCTION public.perm_delete_employee_restore(_audit_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE a record; r record; prof jsonb;
BEGIN
  SELECT * INTO a FROM backup_permdelete_20261208.perm_delete_audit WHERE id = _audit_id AND restored_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nothing to restore' USING ERRCODE = 'PD409'; END IF;
  SELECT row_data INTO prof FROM backup_permdelete_20261208.perm_delete_rows WHERE audit_id = _audit_id AND source_table = 'profiles';
  UPDATE public.profiles SET full_name = prof->>'full_name', nickname = prof->>'nickname', email = prof->>'email',
    phone_number = prof->>'phone_number', birthday = (prof->>'birthday')::date, profile_photo_url = prof->>'profile_photo_url',
    weekly_availability = prof->'weekly_availability', ui_prefs = coalesce(prof->'ui_prefs','{}'::jsonb), app_version = prof->>'app_version',
    deleted_at = NULL, deleted_by = NULL, former_name = NULL,
    -- 0135: the old PINs were wiped on delete; a restored person gets a fresh 4-digit PIN and sets a new 6-digit PIN.
    employee_pin = COALESCE(employee_pin, public.generate_unique_pin())
  WHERE id = a.target_id;
  INSERT INTO public.pin_pending_audit (target_user_id, actor_user_id, action)
  VALUES (a.target_id, a.caller_id, 'restored_with_new_pin');
  FOR r IN SELECT source_table, row_data FROM backup_permdelete_20261208.perm_delete_rows
           WHERE audit_id = _audit_id AND source_table NOT IN ('profiles','shift_reminder_log') ORDER BY id
  LOOP
    EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT DO NOTHING', r.source_table, r.source_table) USING r.row_data;
  END LOOP;
  FOR r IN SELECT row_data FROM backup_permdelete_20261208.perm_delete_rows WHERE audit_id = _audit_id AND source_table = 'shift_reminder_log' ORDER BY id
  LOOP
    INSERT INTO public.shift_reminder_log SELECT * FROM jsonb_populate_record(NULL::public.shift_reminder_log, r.row_data) ON CONFLICT DO NOTHING;
  END LOOP;
  UPDATE backup_permdelete_20261208.perm_delete_audit SET restored_at = now() WHERE id = _audit_id;
END $function$;

