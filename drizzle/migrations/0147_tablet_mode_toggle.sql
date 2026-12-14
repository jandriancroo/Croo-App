-- Shared tablet mode, part 1: the Tablet mode switch (Jordan named this ship on the Dec 13, 2026 9:26 PM call).
-- Written by Ryan (Grok Bot) directly in git.
--
-- ADDITIVE ONLY. What this adds:
--   * location_settings.tablet_mode_enabled (default false = today's behavior everywhere) and
--     location_settings.tablet_mode_min_pin_length (default 4, allowed 4 or 6). The 6-digit value is
--     schema-ready only; nothing sets it and the default keeps today's 4-digit codes working.
--   * Server-side admin gate: only an org admin (organization_members admin of the store's org, a
--     user_roles org_admin+ with access to the store, or a super admin) may change either column, on
--     ANY write path (trigger), not just in the UI. RPC set_tablet_mode(location, on) for the screen.
--   * tablet_mode_audit_log: one row per change (who, when, store, old value, new value).
--
-- What it does NOT change: no existing column, RLS policy (incl. the parked "Anon can read ... for
-- kiosk" policies) or function. Other location_settings saves (themes, birthdays, store settings) pass
-- through the new trigger untouched unless they change a tablet_mode column. Nothing here reads or
-- writes time_punches, PINs, punch_pin_lockouts, labor_rules or any clock-in / clock-out / break logic.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0147_tablet_mode_toggle.down.sql

-- 1. Settings columns ---------------------------------------------------------------------------
ALTER TABLE public.location_settings ADD COLUMN IF NOT EXISTS tablet_mode_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.location_settings ADD COLUMN IF NOT EXISTS tablet_mode_min_pin_length smallint NOT NULL DEFAULT 4;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'location_settings_tablet_mode_min_pin_length_chk') THEN
    ALTER TABLE public.location_settings
      ADD CONSTRAINT location_settings_tablet_mode_min_pin_length_chk CHECK (tablet_mode_min_pin_length IN (4, 6));
  END IF;
END
$do$;

-- 2. Audit table ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tablet_mode_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL,
  organization_id uuid,
  setting text NOT NULL DEFAULT 'tablet_mode_enabled',
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now(),
  old_value text,
  new_value text
);
CREATE INDEX IF NOT EXISTS tablet_mode_audit_log_location_idx ON public.tablet_mode_audit_log (location_id, changed_at DESC);

ALTER TABLE public.tablet_mode_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tablet_mode_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tablet_mode_audit_log TO authenticated;
GRANT ALL ON public.tablet_mode_audit_log TO service_role;

-- 3. Who may change Tablet mode ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._tablet_mode_can_manage(_uid uuid, _location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
  SELECT _uid IS NOT NULL AND _location_id IS NOT NULL AND (
    public.is_super_admin(_uid)
    OR EXISTS (
      SELECT 1 FROM public.locations l
      WHERE l.id = _location_id AND public.is_org_admin(_uid, l.organization_id)
    )
    OR (public.has_role_or_higher(_uid, 'org_admin') AND public.has_location_access(_uid, _location_id))
  )
$fn$;
REVOKE ALL ON FUNCTION public._tablet_mode_can_manage(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tablet_mode_can_manage(uuid, uuid) TO service_role;

-- Caller-only wrapper (RLS + the settings screen).
CREATE OR REPLACE FUNCTION public.can_manage_tablet_mode(_location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
  SELECT public._tablet_mode_can_manage(auth.uid(), _location_id)
$fn$;
REVOKE ALL ON FUNCTION public.can_manage_tablet_mode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_tablet_mode(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Tablet mode admins read audit" ON public.tablet_mode_audit_log;
CREATE POLICY "Tablet mode admins read audit" ON public.tablet_mode_audit_log
  FOR SELECT TO authenticated USING (public.can_manage_tablet_mode(location_id));

-- 4. Guard + audit on location_settings (every write path) ------------------------------------------
CREATE OR REPLACE FUNCTION public._location_settings_tablet_mode_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.tablet_mode_enabled IS NOT DISTINCT FROM OLD.tablet_mode_enabled
     AND NEW.tablet_mode_min_pin_length IS NOT DISTINCT FROM OLD.tablet_mode_min_pin_length THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.tablet_mode_enabled IS NOT TRUE AND coalesce(NEW.tablet_mode_min_pin_length, 4) = 4 THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NULL THEN
    -- Server-side jobs / migrations (no signed-in user) may change it; browsers never can.
    IF current_user IN ('anon', 'authenticated') THEN
      RAISE EXCEPTION 'Only org admins can change Tablet mode' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- Runs as the caller: uses the caller-only wrapper (same rule as _tablet_mode_can_manage).
  IF NOT public.can_manage_tablet_mode(NEW.location_id) THEN
    RAISE EXCEPTION 'Only org admins can change Tablet mode' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$fn$;

CREATE OR REPLACE FUNCTION public._location_settings_tablet_mode_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_org uuid;
BEGIN
  SELECT l.organization_id INTO v_org FROM public.locations l WHERE l.id = NEW.location_id;
  IF (TG_OP = 'INSERT' AND NEW.tablet_mode_enabled IS TRUE)
     OR (TG_OP = 'UPDATE' AND NEW.tablet_mode_enabled IS DISTINCT FROM OLD.tablet_mode_enabled) THEN
    INSERT INTO public.tablet_mode_audit_log (location_id, organization_id, setting, changed_by, old_value, new_value)
    VALUES (NEW.location_id, v_org, 'tablet_mode_enabled', auth.uid(),
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.tablet_mode_enabled::text ELSE NULL END,
            NEW.tablet_mode_enabled::text);
  END IF;
  IF (TG_OP = 'INSERT' AND coalesce(NEW.tablet_mode_min_pin_length, 4) <> 4)
     OR (TG_OP = 'UPDATE' AND NEW.tablet_mode_min_pin_length IS DISTINCT FROM OLD.tablet_mode_min_pin_length) THEN
    INSERT INTO public.tablet_mode_audit_log (location_id, organization_id, setting, changed_by, old_value, new_value)
    VALUES (NEW.location_id, v_org, 'tablet_mode_min_pin_length', auth.uid(),
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.tablet_mode_min_pin_length::text ELSE NULL END,
            NEW.tablet_mode_min_pin_length::text);
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION public._location_settings_tablet_mode_audit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_location_settings_tablet_mode_guard ON public.location_settings;
CREATE TRIGGER trg_location_settings_tablet_mode_guard
  BEFORE INSERT OR UPDATE ON public.location_settings
  FOR EACH ROW EXECUTE FUNCTION public._location_settings_tablet_mode_guard();
DROP TRIGGER IF EXISTS trg_location_settings_tablet_mode_audit ON public.location_settings;
CREATE TRIGGER trg_location_settings_tablet_mode_audit
  AFTER INSERT OR UPDATE ON public.location_settings
  FOR EACH ROW EXECUTE FUNCTION public._location_settings_tablet_mode_audit();

-- 5. The settings screen's save ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_tablet_mode(_location_id uuid, _enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  IF _location_id IS NULL OR _enabled IS NULL THEN
    RAISE EXCEPTION 'Missing store or value' USING ERRCODE = '22023';
  END IF;
  IF NOT public._tablet_mode_can_manage(auth.uid(), _location_id) THEN
    RAISE EXCEPTION 'Only org admins can change Tablet mode' USING ERRCODE = '42501';
  END IF;
  UPDATE public.location_settings SET tablet_mode_enabled = _enabled, updated_at = now()
   WHERE location_id = _location_id;
  IF NOT FOUND THEN
    INSERT INTO public.location_settings (location_id, tablet_mode_enabled) VALUES (_location_id, _enabled)
    ON CONFLICT (location_id) DO UPDATE SET tablet_mode_enabled = EXCLUDED.tablet_mode_enabled, updated_at = now();
  END IF;
  RETURN _enabled;
END
$fn$;
REVOKE ALL ON FUNCTION public.set_tablet_mode(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tablet_mode(uuid, boolean) TO authenticated, service_role;
