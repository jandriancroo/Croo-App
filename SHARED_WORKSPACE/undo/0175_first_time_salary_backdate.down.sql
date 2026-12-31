-- Undo 0175: drop the bounds functions. Restore the previous salary functions from
-- src/lib/__fixtures__/salary_live_pre0175.sql (live definitions read 2026-12-26) if a full undo is needed.
DROP FUNCTION IF EXISTS public.salary_start_bounds(uuid, uuid[]);
DROP FUNCTION IF EXISTS public._salary_start_bounds(uuid, uuid[]);
