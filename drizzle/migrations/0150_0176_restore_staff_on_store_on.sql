-- Scheduling & Labor #12 (Jordan, Dec 26 2026): when a store is turned back on, restore the employees
-- who were automatically deactivated when it was switched off (0137, auto_deactivation_log).
-- Previously inactive employees stay inactive. Deleted employees stay deleted. Someone an admin later
-- deactivated by hand stays inactive.
-- Not retroactive: applying this migration changes no employee. Only a later switch-on restores anyone.
-- Existing permissions unchanged (still super admin only). Salary behavior unchanged: reactivation goes
-- through profiles.is_active, so the existing salary trigger runs exactly as for a manual reactivation.

-- 1) Mark an automatic deactivation as used once the person is active again, or once an admin turns
--    them off by hand. A used row is never restored by a later store switch-on.
ALTER TABLE public.auto_deactivation_log ADD COLUMN IF NOT EXISTS restored_at timestamptz;
ALTER TABLE public.auto_deactivation_log ADD COLUMN IF NOT EXISTS restored_by uuid;

CREATE OR REPLACE FUNCTION public._auto_deactivation_log_consume()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_active IS NOT DISTINCT FROM OLD.is_active THEN
    RETURN NEW;
  END IF;
  -- Became active again (manual reactivation): the automatic deactivation is finished.
  IF coalesce(NEW.is_active, true) AND NOT coalesce(OLD.is_active, true) THEN
    UPDATE public.auto_deactivation_log
       SET restored_at = now(), restored_by = auth.uid()
     WHERE user_id = NEW.id AND restored_at IS NULL;
  END IF;
  -- Turned inactive by hand while already inactive cannot happen; turning an active person off by hand
  -- is recorded by the automatic path itself only when it inserts a new log row afterwards.
  IF NOT coalesce(NEW.is_active, true) AND coalesce(OLD.is_active, true)
     AND coalesce(current_setting('app.auto_deactivation', true), '') <> 'on' THEN
    UPDATE public.auto_deactivation_log
       SET restored_at = now(), restored_by = auth.uid()
     WHERE user_id = NEW.id AND restored_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._auto_deactivation_log_consume() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_auto_deactivation_log_consume ON public.profiles;
CREATE TRIGGER trg_auto_deactivation_log_consume
  AFTER UPDATE OF is_active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._auto_deactivation_log_consume();

-- 2) Automatic deactivation marks its own update so the consume trigger does not close the row it is about to log.
CREATE OR REPLACE FUNCTION public._auto_deactivate_orphaned_staff(_location_ids uuid[], _actor uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _n integer := 0;
BEGIN
  IF _location_ids IS NULL OR cardinality(_location_ids) = 0 THEN
    RETURN 0;
  END IF;
  PERFORM set_config('app.auto_deactivation', 'on', true);
  WITH victims AS (
    SELECT p.id,
           (SELECT u.location_id FROM public.user_locations u
             WHERE u.user_id = p.id AND u.location_id = ANY(_location_ids)
             ORDER BY u.created_at, u.location_id LIMIT 1) AS trigger_location_id
      FROM public.profiles p
     WHERE p.deleted_at IS NULL
       AND COALESCE(p.is_active, true)
       AND EXISTS (SELECT 1 FROM public.user_locations u WHERE u.user_id = p.id AND u.location_id = ANY(_location_ids))
       AND NOT EXISTS (
         SELECT 1 FROM public.user_locations u
           JOIN public.locations l ON l.id = u.location_id
           LEFT JOIN public.organizations o ON o.id = l.organization_id
          WHERE u.user_id = p.id AND COALESCE(l.is_active, true) AND COALESCE(o.is_active, true))
       AND NOT EXISTS (SELECT 1 FROM public.user_roles r
                        WHERE r.user_id = p.id AND r.role::text IN ('super_admin', 'brand_admin', 'org_admin', 'fbc'))
       AND NOT EXISTS (SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id AND om.org_role = 'admin')
       AND NOT EXISTS (SELECT 1 FROM public.brand_members bm WHERE bm.user_id = p.id AND bm.brand_role = 'admin')
       AND NOT EXISTS (SELECT 1 FROM public.punch_clock_devices d WHERE d.auth_user_id = p.id)
  ), upd AS (
    UPDATE public.profiles p SET is_active = false
      FROM victims v WHERE p.id = v.id
    RETURNING p.id
  ), lg AS (
    INSERT INTO public.auto_deactivation_log (user_id, location_id, actor)
    SELECT v.id, v.trigger_location_id, _actor FROM victims v JOIN upd ON upd.id = v.id
    RETURNING 1
  )
  SELECT count(*) INTO _n FROM upd;
  PERFORM set_config('app.auto_deactivation', 'off', true);
  RETURN _n;
END $$;
REVOKE EXECUTE ON FUNCTION public._auto_deactivate_orphaned_staff(uuid[], uuid) FROM PUBLIC, anon, authenticated;

-- 3) Restore people whose unused automatic deactivation belongs to a store that was just turned back on,
--    who are still inactive, not deleted, and who now have at least one store that is on.
CREATE OR REPLACE FUNCTION public._auto_reactivate_restored_staff(_location_ids uuid[], _actor uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _n integer := 0;
BEGIN
  IF _location_ids IS NULL OR cardinality(_location_ids) = 0 THEN
    RETURN 0;
  END IF;
  WITH candidates AS (
    SELECT DISTINCT p.id
      FROM public.auto_deactivation_log lg
      JOIN public.profiles p ON p.id = lg.user_id
     WHERE lg.restored_at IS NULL
       AND lg.location_id = ANY(_location_ids)
       AND p.deleted_at IS NULL
       AND NOT COALESCE(p.is_active, true)
       AND EXISTS (
         SELECT 1 FROM public.user_locations u
           JOIN public.locations l ON l.id = u.location_id
           LEFT JOIN public.organizations o ON o.id = l.organization_id
          WHERE u.user_id = p.id AND COALESCE(l.is_active, true) AND COALESCE(o.is_active, true))
  ), upd AS (
    UPDATE public.profiles p SET is_active = true
      FROM candidates c WHERE p.id = c.id
    RETURNING p.id
  )
  SELECT count(*) INTO _n FROM upd;
  -- The consume trigger marks their log rows used when is_active flips back to true.
  RETURN _n;
END $$;
REVOKE EXECUTE ON FUNCTION public._auto_reactivate_restored_staff(uuid[], uuid) FROM PUBLIC, anon, authenticated;

-- 4) One store switched on.
CREATE OR REPLACE FUNCTION public.set_location_active(_location_id uuid, _active boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _uid uuid := auth.uid(); _org_active boolean; _found boolean; _was_active boolean; _staff int := 0; _restored int := 0;
BEGIN
  IF _uid IS NULL OR NOT public.is_super_admin(_uid) THEN
    RAISE EXCEPTION 'Only a super admin can switch locations on or off' USING ERRCODE = '42501';
  END IF;
  SELECT true, COALESCE(o.is_active, true), COALESCE(l.is_active, true) INTO _found, _org_active, _was_active
    FROM public.locations l LEFT JOIN public.organizations o ON o.id = l.organization_id
   WHERE l.id = _location_id;
  IF NOT COALESCE(_found, false) THEN
    RAISE EXCEPTION 'Location not found' USING ERRCODE = 'P0002';
  END IF;
  IF _active THEN
    IF NOT _org_active THEN
      RAISE EXCEPTION 'Turn the organization back on first' USING ERRCODE = '22023';
    END IF;
    UPDATE public.locations
       SET is_active = true, deactivated_at = NULL, deactivated_by = NULL, deactivated_by_org = false
     WHERE id = _location_id;
    IF NOT _was_active THEN
      _restored := public._auto_reactivate_restored_staff(ARRAY[_location_id], _uid);
    END IF;
  ELSE
    UPDATE public.locations
       SET is_active = false,
           deactivated_at = COALESCE(CASE WHEN is_active THEN now() END, deactivated_at, now()),
           deactivated_by = CASE WHEN is_active OR deactivated_by IS NULL THEN _uid ELSE deactivated_by END,
           deactivated_by_org = false
     WHERE id = _location_id;
    IF _was_active THEN
      _staff := public._auto_deactivate_orphaned_staff(ARRAY[_location_id], _uid);
    END IF;
  END IF;
  RETURN jsonb_build_object('location_id', _location_id, 'is_active', _active, 'staff_deactivated', _staff, 'staff_reactivated', _restored);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_location_active(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_location_active(uuid, boolean) TO authenticated, service_role;

-- 5) Whole organization switched on: restore for the stores that switch-on turns back on.
CREATE OR REPLACE FUNCTION public.set_organization_active(_org_id uuid, _active boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _uid uuid := auth.uid(); _n int := 0; _ids uuid[]; _staff int := 0; _restored int := 0;
BEGIN
  IF _uid IS NULL OR NOT public.is_super_admin(_uid) THEN
    RAISE EXCEPTION 'Only a super admin can switch organizations on or off' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = _org_id) THEN
    RAISE EXCEPTION 'Organization not found' USING ERRCODE = 'P0002';
  END IF;
  IF _active THEN
    UPDATE public.organizations SET is_active = true, deactivated_at = NULL, deactivated_by = NULL WHERE id = _org_id;
    WITH u AS (
      UPDATE public.locations
         SET is_active = true, deactivated_at = NULL, deactivated_by = NULL, deactivated_by_org = false
       WHERE organization_id = _org_id AND deactivated_by_org
      RETURNING id)
    SELECT array_agg(id), count(*)::int INTO _ids, _n FROM u;
    _restored := public._auto_reactivate_restored_staff(_ids, _uid);
  ELSE
    UPDATE public.organizations
       SET is_active = false, deactivated_at = COALESCE(deactivated_at, now()), deactivated_by = COALESCE(deactivated_by, _uid)
     WHERE id = _org_id;
    WITH u AS (
      UPDATE public.locations
         SET is_active = false, deactivated_at = now(), deactivated_by = _uid, deactivated_by_org = true
       WHERE organization_id = _org_id AND is_active
      RETURNING id)
    SELECT array_agg(id), count(*)::int INTO _ids, _n FROM u;
    _staff := public._auto_deactivate_orphaned_staff(_ids, _uid);
  END IF;
  RETURN jsonb_build_object('organization_id', _org_id, 'is_active', _active, 'locations_changed', _n, 'staff_deactivated', _staff, 'staff_reactivated', _restored);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_organization_active(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_organization_active(uuid, boolean) TO authenticated, service_role;
