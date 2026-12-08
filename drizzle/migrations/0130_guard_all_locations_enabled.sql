CREATE OR REPLACE FUNCTION public.guard_all_locations_enabled()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF NEW.all_locations_enabled IS NOT DISTINCT FROM OLD.all_locations_enabled THEN RETURN NEW; END IF;
  IF v_uid IS NULL AND coalesce(auth.role(), '') NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF v_uid IS NOT NULL AND (public.has_role(v_uid, 'admin'::app_role) OR public.is_super_admin(v_uid)) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'permission denied: only admins can change all_locations_enabled' USING ERRCODE = '42501';
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_all_locations_enabled() FROM PUBLIC, anon;
CREATE TRIGGER guard_all_locations_enabled BEFORE UPDATE OF all_locations_enabled ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_all_locations_enabled();
-- ROLLBACK: DROP TRIGGER guard_all_locations_enabled ON public.profiles; DROP FUNCTION public.guard_all_locations_enabled();