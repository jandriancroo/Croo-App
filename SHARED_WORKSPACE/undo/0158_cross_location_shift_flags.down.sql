-- Undo 0158 cross-store double-booking flag (Ryan, Dec 15 2026).
-- Removes the read-only function only. No tables or data are changed by 0158.
DROP FUNCTION IF EXISTS public.cross_location_shift_flags(uuid, date, date);
