-- Undo 0165 paid time off save check (Ryan, Dec 15 2026).
-- Removes the save trigger and both functions. The audit table is RENAMED (not dropped) so the override history is
-- kept: paid_time_off_overrides -> paid_time_off_overrides_archived_0165, with client read access removed.
-- Drop it by hand only if Jordan says so.
BEGIN;
DROP TRIGGER IF EXISTS trg_paid_time_off_eligibility ON public.availability_requests;
DROP FUNCTION IF EXISTS public.enforce_paid_time_off_eligibility();
DROP FUNCTION IF EXISTS public.submit_paid_time_off_override(uuid, uuid, text, date, date, time, time, numeric, text, text);
DROP FUNCTION IF EXISTS public._paid_time_off_can_override(uuid, uuid);
DO $u$
BEGIN
  IF to_regclass('public.paid_time_off_overrides') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Paid time off overrides readable by the admin or store managers" ON public.paid_time_off_overrides;
    ALTER TABLE public.paid_time_off_overrides RENAME TO paid_time_off_overrides_archived_0165;
    REVOKE ALL ON TABLE public.paid_time_off_overrides_archived_0165 FROM PUBLIC, anon, authenticated;
  END IF;
END
$u$;
COMMIT;
