-- UNDO for drizzle/migrations/0139_temporary_availability_block_windows.sql  (saved only, NOT run)
-- Restores the 0138 guard (date-only overlap check) and removes the windows column + helpers.
-- WARNING: dropping the column discards any per-weekday windows people saved after 0139 (authored as 0140; Lovable recorded it as 0139). Back them up first:
--   SELECT id, user_id, name, start_date, end_date, weekly_windows FROM public.temporary_availability_blocks WHERE weekly_windows IS NOT NULL;
-- After this runs, a block that had windows becomes a FULL-DAY block over its dates, and two blocks that
-- were allowed to overlap by time of day would then overlap in the date-only sense (the old trigger only
-- checks NEW rows, so existing rows stay; fix or delete one of each pair by hand).
-- Publish the previous build too (revert the code commits) or the app will ask for the dropped column.

CREATE OR REPLACE FUNCTION public._temporary_availability_blocks_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _clash record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'A temporary availability block cannot be moved to another person' USING ERRCODE = '42501';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  ELSE
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
    NEW.created_at := now();
  END IF;
  NEW.name := btrim(NEW.name);
  NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
  NEW.updated_at := now();

  PERFORM pg_advisory_xact_lock(hashtext('temporary_availability_blocks:' || NEW.user_id::text));

  SELECT b.name, b.start_date, b.end_date INTO _clash
    FROM public.temporary_availability_blocks b
   WHERE b.user_id = NEW.user_id
     AND b.id <> NEW.id
     AND b.start_date <= NEW.end_date
     AND b.end_date >= NEW.start_date
   ORDER BY b.start_date
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Overlaps "%" (% to %)', _clash.name, _clash.start_date, _clash.end_date
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public._temporary_availability_blocks_guard() FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public._temporary_availability_day_ranges(jsonb, text);
DROP FUNCTION IF EXISTS public._temporary_availability_normalize_windows(jsonb);
ALTER TABLE public.temporary_availability_blocks DROP COLUMN IF EXISTS weekly_windows;
