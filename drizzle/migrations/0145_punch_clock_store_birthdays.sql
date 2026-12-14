-- Punch clock birthdays on paired tablets (theme wiring fix 1). Jordan named this ship on the Dec 13, 2026 call.
-- Written by Ryan (Grok Bot) directly in git.
--
-- Problem: a paired punch clock tablet signs in as its own device user. It has no read rule on
-- public.user_locations, so the tablet's "who works here" read came back empty and the
-- Happy Birthday screen never showed on paired tablets.
--
-- ADDITIVE ONLY. What this adds:
--   * public.punch_clock_store_birthdays(_location_id uuid)
--       Answers ONLY for a live paired punch clock device (punch_clock_devices, revoked_at IS NULL)
--       and ONLY for that device's own store (the store comes from the device row; a different
--       _location_id returns nothing). Returns, for active staff assigned to that store who have a
--       birthday: id, first_name, display_name (= profiles.full_name, the name the screen already
--       shows), birth_month, birth_day. Never the birth year, never any other profile column.
--   * EXECUTE for authenticated + service_role only (anon / PUBLIC revoked).
--
-- What it does NOT change: no table, column, RLS policy, trigger or existing function is altered.
-- No broader read on user_locations or profiles. Nothing here reads or writes time_punches, PINs,
-- punch_pin_lockouts, labor_rules or any clock-in / clock-out / break logic.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0145_punch_clock_store_birthdays.down.sql

CREATE OR REPLACE FUNCTION public.punch_clock_store_birthdays(_location_id uuid)
RETURNS TABLE (id uuid, first_name text, display_name text, birth_month integer, birth_day integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id,
         split_part(btrim(coalesce(p.full_name, '')), ' ', 1) AS first_name,
         p.full_name AS display_name,
         extract(month FROM p.birthday)::integer AS birth_month,
         extract(day FROM p.birthday)::integer AS birth_day
  FROM public.profiles p
  WHERE _location_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.punch_clock_devices d
      WHERE d.auth_user_id = auth.uid()
        AND d.revoked_at IS NULL
        AND d.location_id = _location_id
    )
    AND p.is_active = true
    AND p.birthday IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.user_locations ul
      WHERE ul.user_id = p.id AND ul.location_id = _location_id
    )
$$;

REVOKE ALL ON FUNCTION public.punch_clock_store_birthdays(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.punch_clock_store_birthdays(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.punch_clock_store_birthdays(uuid) IS
  'Punch clock Happy Birthday list for a paired tablet: own store only, first/display name + birth month/day only. Theme wiring fix 1 (0145).';
