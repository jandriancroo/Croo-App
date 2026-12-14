-- Undo for drizzle/migrations/0153_new_store_logbook_template.sql
-- Removes the new-store logbook template trigger, its function and the two template tables.
-- Categories already seeded into stores are KEPT (they belong to those stores; deleting them could
-- orphan logbook entries). The old Read & Sign trigger was never changed, so new stores go back to
-- getting only Read & Sign (+ Weekly Summary on Monday), exactly as before 0153.
DROP TRIGGER IF EXISTS trg_locations_seed_logbook_template ON public.locations;
DROP FUNCTION IF EXISTS public.seed_logbook_template_for_new_location();
DROP TABLE IF EXISTS public.logbook_template_fields;
DROP TABLE IF EXISTS public.logbook_template_categories;

-- Previous live body of auto_create_read_and_sign_category (read Dec 14 2026).
CREATE OR REPLACE FUNCTION public.auto_create_read_and_sign_category()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.logbook_categories (name, location_id, display_order, is_active, alert_enabled, push_notification_enabled)
  VALUES ('Read & Sign', NEW.id, 1000, true, false, false);
  RETURN NEW;
END;
$$;
