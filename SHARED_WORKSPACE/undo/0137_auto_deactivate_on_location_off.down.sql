-- UNDO for 0137_auto_deactivate_on_location_off.sql  (saved only, NOT run)
-- Restores the exact live definitions of set_location_active / set_organization_active that were
-- in place on 2026-12-08 before 0137 (pulled from the live database with pg_get_functiondef;
-- identical in behaviour to drizzle/migrations/0095_location_org_active_switch.sql).
-- Does NOT touch public.auto_deactivation_log (kept as the record of who was auto-deactivated)
-- and does NOT reactivate anyone. To reactivate people the rule switched off, see the note at the bottom.

CREATE OR REPLACE FUNCTION public.set_location_active(_location_id uuid, _active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _uid uuid := auth.uid(); _org_active boolean; _found boolean;
BEGIN
  IF _uid IS NULL OR NOT public.is_super_admin(_uid) THEN
    RAISE EXCEPTION 'Only a super admin can switch locations on or off' USING ERRCODE = '42501';
  END IF;
  SELECT true, COALESCE(o.is_active, true) INTO _found, _org_active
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
  END IF;
  RETURN jsonb_build_object('location_id', _location_id, 'is_active', _active);
END $function$;

CREATE OR REPLACE FUNCTION public.set_organization_active(_org_id uuid, _active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _uid uuid := auth.uid(); _n int := 0;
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
    UPDATE public.locations
       SET is_active = false, deactivated_at = now(), deactivated_by = _uid, deactivated_by_org = true
     WHERE organization_id = _org_id AND is_active;
    GET DIAGNOSTICS _n = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object('organization_id', _org_id, 'is_active', _active, 'locations_changed', _n);
END $function$;

DROP FUNCTION IF EXISTS public._auto_deactivate_orphaned_staff(uuid[], uuid);

-- To reactivate people the rule switched off (manual, review first):
--   SELECT l.user_id, p.full_name, l.at FROM public.auto_deactivation_log l JOIN public.profiles p ON p.id = l.user_id ORDER BY l.at;
--   UPDATE public.profiles SET is_active = true WHERE id IN (SELECT user_id FROM public.auto_deactivation_log WHERE at >= '<date>');
-- (sessions were revoked on deactivate; they just sign in again.)
-- Optional: DROP TABLE public.auto_deactivation_log;  (only after the log is no longer needed)
