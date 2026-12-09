-- Undo for 0135_six_digit_pin_admin_tools (restores the Dec 8 2026 pre-ship definitions verbatim).
DROP TRIGGER IF EXISTS trg_pin6_guard_store_add ON public.user_locations;
DROP FUNCTION IF EXISTS public.pin6_guard_store_add();
DROP FUNCTION IF EXISTS public.admin_save_six_digit_pin(uuid, text);
DROP FUNCTION IF EXISTS public.admin_generate_six_digit_pin(uuid);
DROP FUNCTION IF EXISTS public.admin_reveal_six_digit_pin(uuid);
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
  RETURN QUERY
  SELECT p.pin_pending, p.pin_pending_plaintext, p.pin_pending_set_at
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
    deleted_at = now(), deleted_by = _caller
  WHERE id = _target;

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
    deleted_at = NULL, deleted_by = NULL, former_name = NULL
  WHERE id = a.target_id;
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

DROP FUNCTION IF EXISTS public.pin6_is_taken(text, uuid, uuid);
DROP FUNCTION IF EXISTS public.pin6_can_manage(uuid, uuid);
-- Keep the log unless Jordan says otherwise: DROP TABLE IF EXISTS public.pin_reveal_log;
-- Note: PINs already wiped by deletes after the ship are not restored by this undo (there is no copy, by design).

-- 0136 can stay; it only widens the allowed values
