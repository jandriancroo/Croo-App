-- Undo 0167_cancel_shift_offer.sql (NOT APPLIED). Removes only the new function; no data or policy changes.
DROP FUNCTION IF EXISTS public.cancel_shift_offer(uuid);
