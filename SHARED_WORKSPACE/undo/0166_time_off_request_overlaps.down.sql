-- Undo 0166 time-off overlap warning (Ryan, Dec 15 2026). Read-only function; no data changes.
BEGIN;
DROP FUNCTION IF EXISTS public.time_off_request_overlaps(uuid);
COMMIT;
