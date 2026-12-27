-- Undo for supabase/migrations/20261227190000_punch_device_clock_in_rules.sql
-- Drops the tablet early clock-in lookup. Paired tablets go back to treating early clock-in as off.
-- labor_rules policies and data are not touched by the migration or this undo.
DROP FUNCTION IF EXISTS public.punch_device_clock_in_rules(uuid);
