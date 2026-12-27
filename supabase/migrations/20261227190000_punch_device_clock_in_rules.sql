-- Playa NJ early clock-in: paired punch tablets could not read labor_rules, so the punch clock
-- treated early clock-in as off and only allowed clock-in at the scheduled start.
--
-- Smallest fix: a read-only function that returns ONLY the two early clock-in fields,
-- and only for an active (not revoked) paired tablet's own store.
-- No policy on labor_rules changes, so break lengths and other rules stay hidden from tablets.

CREATE OR REPLACE FUNCTION public.punch_device_clock_in_rules(_location_id uuid)
RETURNS TABLE (allow_early_clock_in boolean, early_clock_in_minutes integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT lr.allow_early_clock_in, lr.early_clock_in_minutes
  FROM public.labor_rules lr
  WHERE auth.uid() IS NOT NULL
    AND public.is_punch_device(auth.uid())
    AND _location_id IS NOT NULL
    AND _location_id = public.punch_device_location(auth.uid())
    AND lr.location_id = _location_id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.punch_device_clock_in_rules(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.punch_device_clock_in_rules(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.punch_device_clock_in_rules(uuid) TO authenticated;

COMMENT ON FUNCTION public.punch_device_clock_in_rules(uuid) IS
  'Early clock-in settings (allow_early_clock_in, early_clock_in_minutes) for an active paired punch tablet''s own store only. Returns no row otherwise.';
