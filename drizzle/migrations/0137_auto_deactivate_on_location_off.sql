-- Auto-deactivate staff when their last active store is switched off.
-- Ordered by Jordan on 2026-12-08 (live call, 11:31 PM PT). Supersedes the Nov 13 plan line
-- "Employee accounts, roles and assignments are never changed" for the switch-OFF path only.
-- Not retroactive: only people attached to a store switched off IN THIS CALL are considered.
-- Switching a store back on never reactivates anyone. Idempotent (safe to re-run).

-- 1) Durable log of every automatic deactivation (super admin read only).
CREATE TABLE IF NOT EXISTS public.auto_deactivation_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  location_id uuid,
  actor uuid,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auto_deactivation_log_user_idx ON public.auto_deactivation_log (user_id, at DESC);
REVOKE ALL ON public.auto_deactivation_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.auto_deactivation_log TO authenticated;
GRANT ALL ON public.auto_deactivation_log TO service_role;
ALTER TABLE public.auto_deactivation_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Super admins can view auto deactivation log" ON public.auto_deactivation_log;
CREATE POLICY "Super admins can view auto deactivation log" ON public.auto_deactivation_log
  FOR SELECT TO authenticated USING (public.is_super_admin(auth.uid()));

-- 2) Internal helper. Deactivates non-deleted, active people with at least one store row whose
--    every assigned store is now off (store off, or its org off). Skips super admins, org/brand-level
--    admins (not store-based) and punch clock tablet logins. Same field as the manual deactivate
--    (profiles.is_active), so revoke_sessions_on_deactivate signs them out. Returns the count.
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
  RETURN _n;
END $$;
REVOKE EXECUTE ON FUNCTION public._auto_deactivate_orphaned_staff(uuid[], uuid) FROM PUBLIC, anon, authenticated;

-- 3) Super-admin switch for one location (same as 0095, plus the auto-deactivate on switch OFF).
CREATE OR REPLACE FUNCTION public.set_location_active(_location_id uuid, _active boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _uid uuid := auth.uid(); _org_active boolean; _found boolean; _was_active boolean; _staff int := 0;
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
  RETURN jsonb_build_object('location_id', _location_id, 'is_active', _active, 'staff_deactivated', _staff);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_location_active(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_location_active(uuid, boolean) TO authenticated, service_role;

-- 4) Super-admin switch for a whole organization (same as 0095, plus the same rule for the stores it turns off).
CREATE OR REPLACE FUNCTION public.set_organization_active(_org_id uuid, _active boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _uid uuid := auth.uid(); _n int := 0; _ids uuid[]; _staff int := 0;
BEGIN
  IF _uid IS NULL OR NOT public.is_super_admin(_uid) THEN
    RAISE EXCEPTION 'Only a super admin can switch organizations on or off' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = _org_id) THEN
    RAISE EXCEPTION 'Organization not found' USING ERRCODE = 'P0002';
  END IF;
  IF _active THEN
    UPDATE public.organizations SET is_active = true, deactivated_at = NULL, deactivated_by = NULL WHERE id = _org_id;
    UPDATE public.locations
       SET is_active = true, deactivated_at = NULL, deactivated_by = NULL, deactivated_by_org = false
     WHERE organization_id = _org_id AND deactivated_by_org;
    GET DIAGNOSTICS _n = ROW_COUNT;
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
  RETURN jsonb_build_object('organization_id', _org_id, 'is_active', _active, 'locations_changed', _n, 'staff_deactivated', _staff);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_organization_active(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_organization_active(uuid, boolean) TO authenticated, service_role;
