-- Undo for drizzle/migrations/0147_tablet_mode_toggle.sql (run the 0148 undo first if 0148 is applied).
-- The app treats a missing tablet_mode_enabled column as "Tablet mode off" (punch clock = today's behavior).
DROP TRIGGER IF EXISTS trg_location_settings_tablet_mode_guard ON public.location_settings;
DROP TRIGGER IF EXISTS trg_location_settings_tablet_mode_audit ON public.location_settings;
DROP FUNCTION IF EXISTS public._location_settings_tablet_mode_guard();
DROP FUNCTION IF EXISTS public._location_settings_tablet_mode_audit();
DROP FUNCTION IF EXISTS public.set_tablet_mode(uuid, boolean);
DROP TABLE IF EXISTS public.tablet_mode_audit_log;
DROP FUNCTION IF EXISTS public.can_manage_tablet_mode(uuid);
DROP FUNCTION IF EXISTS public._tablet_mode_can_manage(uuid, uuid);
ALTER TABLE public.location_settings DROP CONSTRAINT IF EXISTS location_settings_tablet_mode_min_pin_length_chk;
ALTER TABLE public.location_settings DROP COLUMN IF EXISTS tablet_mode_min_pin_length;
ALTER TABLE public.location_settings DROP COLUMN IF EXISTS tablet_mode_enabled;
