-- 0158 Cross-store double-booking flag (Ryan, Dec 15 2026, Jordan named ship 7:22 AM PT).
-- One read-only server function = the single source of truth for "this employee also has a shift
-- at another store in the same org that day". Returns ONLY: employee id, date, other store name,
-- shift start/end, and published-or-draft. No position, notes, station or other employees.
--
-- Security (Andy):
--   * SECURITY DEFINER, SET search_path = public, pg_temp
--   * caller is auth.uid() only; no user id parameter
--   * has_location_access(auth.uid(), _location_id) required, else error
--   * only employees who belong to _location_id (user_locations)
--   * other-store shifts only from stores in the SAME organization as _location_id
--   * date range capped at 45 days
--   * EXECUTE revoked from PUBLIC and anon; granted to authenticated only
-- Draft = same rule the grid uses: schedule not published, or (published with a snapshot and)
-- the shift is new or changed (user / start / end / date) since the last publish.

CREATE OR REPLACE FUNCTION public.cross_location_shift_flags(
  _location_id uuid,
  _start_date date,
  _end_date date
)
RETURNS TABLE (
  user_id uuid,
  shift_date date,
  location_name text,
  start_time time,
  end_time time,
  is_published boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF _location_id IS NULL OR NOT COALESCE(public.has_location_access(auth.uid(), _location_id), false) THEN
    RAISE EXCEPTION 'No access to this location' USING ERRCODE = '42501';
  END IF;
  IF _start_date IS NULL OR _end_date IS NULL OR _end_date < _start_date THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;
  IF _end_date - _start_date > 45 THEN
    RAISE EXCEPTION 'Date range too large (max 45 days)' USING ERRCODE = '22023';
  END IF;

  SELECT l.organization_id INTO _org FROM public.locations l WHERE l.id = _location_id;
  IF _org IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT ss.user_id,
         ss.shift_date,
         ol.name::text,
         ss.start_time,
         ss.end_time,
         CASE
           WHEN COALESCE(s.is_published, false) = false THEN false
           WHEN s.published_shifts_snapshot IS NULL
             OR jsonb_typeof(s.published_shifts_snapshot) <> 'array'
             OR jsonb_array_length(s.published_shifts_snapshot) = 0 THEN true
           ELSE EXISTS (
             SELECT 1
             FROM jsonb_array_elements(s.published_shifts_snapshot) snap
             WHERE snap->>'id' = ss.id::text
               AND snap->>'user_id' IS NOT DISTINCT FROM ss.user_id::text
               AND (snap->>'start_time')::time = ss.start_time
               AND (snap->>'end_time')::time = ss.end_time
               AND (snap->>'shift_date')::date = ss.shift_date
           )
         END
  FROM public.scheduled_shifts ss
  JOIN public.schedules s ON s.id = ss.schedule_id
  JOIN public.locations ol ON ol.id = s.location_id
  WHERE s.location_id <> _location_id
    AND ol.organization_id = _org
    AND ss.shift_date BETWEEN _start_date AND _end_date
    AND ss.user_id IS NOT NULL
    AND COALESCE(ss.is_phantom, false) = false
    AND EXISTS (
      SELECT 1 FROM public.user_locations home
      WHERE home.user_id = ss.user_id AND home.location_id = _location_id
    )
  ORDER BY ss.shift_date, ss.start_time;
END;
$$;

REVOKE ALL ON FUNCTION public.cross_location_shift_flags(uuid, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cross_location_shift_flags(uuid, date, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.cross_location_shift_flags(uuid, date, date) TO authenticated;
