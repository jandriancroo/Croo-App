-- Undo 0164 paid time off eligibility (Ryan, Dec 15 2026). Drops only the functions 0164 added. No data changes.
-- If 0165 is applied, undo 0165 first (its save trigger calls _paid_time_off_date_eligible).
BEGIN;
DROP FUNCTION IF EXISTS public.paid_time_off_eligible_dates(uuid, date, date);
DROP FUNCTION IF EXISTS public._paid_time_off_date_eligible(uuid, uuid, date);
DROP FUNCTION IF EXISTS public._paid_time_off_published_shift_dates(uuid, uuid, date, date);
DROP FUNCTION IF EXISTS public._store_pay_period(uuid, date);
DROP FUNCTION IF EXISTS public._pay_period_bounds(text, date, date);
COMMIT;
