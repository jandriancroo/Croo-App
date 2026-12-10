-- Temporary availability blocks ("Spring Break", "Summer Break", ...).
-- Requested by Jordan on 2026-12-09 (live call). Written by Ryan (Grok Bot), direct edit, not applied.
--
-- One row = one named, dated stretch when a person is UNAVAILABLE (same meaning as approved
-- multi-day time off). Always full calendar dates (date type, so the year is part of the value and a
-- block never repeats yearly). Blocks for the same person may not overlap; end on or after start.
--
-- Who can read/write a person's blocks (one predicate, used by every policy):
--   * the person themself, or
--   * a manager/admin (has_role 'manager' or 'admin', same role pair the time-off UPDATE policy uses)
--     who passes has_location_access for at least one store the person is assigned to
--     (user_locations). has_role alone is never enough: it is not org-scoped.
-- No anon access at all. Idempotent (safe to re-run).

-- 1) Table
CREATE TABLE IF NOT EXISTS public.temporary_availability_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT temporary_availability_blocks_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT temporary_availability_blocks_dates_check CHECK (end_date >= start_date),
  CONSTRAINT temporary_availability_blocks_year_check CHECK (start_date >= DATE '2000-01-01' AND end_date < DATE '2100-01-01')
);
CREATE INDEX IF NOT EXISTS temporary_availability_blocks_user_dates_idx
  ON public.temporary_availability_blocks (user_id, start_date, end_date);

-- 2) Server-side rules (single source of truth): trim name, stamp who/when, keep the owner fixed,
--    and refuse overlaps for the same person. A per-person transaction lock makes two concurrent
--    saves for the same person run one after the other, so they cannot both slip past the check.
--    SECURITY DEFINER so the check sees every row for that person regardless of the caller's RLS.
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

DROP TRIGGER IF EXISTS temporary_availability_blocks_guard ON public.temporary_availability_blocks;
CREATE TRIGGER temporary_availability_blocks_guard
  BEFORE INSERT OR UPDATE ON public.temporary_availability_blocks
  FOR EACH ROW EXECUTE FUNCTION public._temporary_availability_blocks_guard();

-- 3) Policy predicate. Takes only the target person; the actor is always auth.uid(), so a client can
--    only ask "may I manage this person's blocks?", never probe someone else's rights.
--    SECURITY DEFINER so the user_locations lookup is not limited by the caller's own RLS.
--    EXECUTE stays granted to authenticated on purpose: RLS policies run as the caller.
CREATE OR REPLACE FUNCTION public.can_manage_temporary_availability(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    _user_id = auth.uid()
    OR (
      (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role))
      AND EXISTS (
        SELECT 1 FROM public.user_locations ul
         WHERE ul.user_id = _user_id
           AND public.has_location_access(auth.uid(), ul.location_id)
      )
    )
  )
$$;
REVOKE EXECUTE ON FUNCTION public.can_manage_temporary_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_temporary_availability(uuid) TO authenticated;

-- 4) Privileges + RLS. authenticated only; anon gets nothing.
REVOKE ALL ON public.temporary_availability_blocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.temporary_availability_blocks TO authenticated;
GRANT ALL ON public.temporary_availability_blocks TO service_role;
ALTER TABLE public.temporary_availability_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Temporary availability: read own or managed" ON public.temporary_availability_blocks;
CREATE POLICY "Temporary availability: read own or managed" ON public.temporary_availability_blocks
  FOR SELECT TO authenticated
  USING (public.can_manage_temporary_availability(user_id));

DROP POLICY IF EXISTS "Temporary availability: add own or managed" ON public.temporary_availability_blocks;
CREATE POLICY "Temporary availability: add own or managed" ON public.temporary_availability_blocks
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_temporary_availability(user_id));

DROP POLICY IF EXISTS "Temporary availability: edit own or managed" ON public.temporary_availability_blocks;
CREATE POLICY "Temporary availability: edit own or managed" ON public.temporary_availability_blocks
  FOR UPDATE TO authenticated
  USING (public.can_manage_temporary_availability(user_id))
  WITH CHECK (public.can_manage_temporary_availability(user_id));

DROP POLICY IF EXISTS "Temporary availability: delete own or managed" ON public.temporary_availability_blocks;
CREATE POLICY "Temporary availability: delete own or managed" ON public.temporary_availability_blocks
  FOR DELETE TO authenticated
  USING (public.can_manage_temporary_availability(user_id));

COMMENT ON TABLE public.temporary_availability_blocks IS
  'Named, dated stretches when a person is unavailable (e.g. Spring Break). Full dates, no overlaps per person (trigger). Shown on the schedule like time off, labeled Availability.';
