-- Cancel / withdraw an open shift offer (available, or claimed but not yet approved).
-- Who: the person who posted it (offered_by_user_id) or a manager+ at the shift's store.
-- Why an RPC: RLS "Users can cancel their own offers" only lets the poster cancel while
-- status = 'available' AND claimed_by_user_id IS NULL, so a poster could not withdraw once
-- someone claimed it. The manager UPDATE policy also skips general_manager and any store check.
-- Claims are left in place as history; the offer just drops out of Shift Swaps (feed lists only available/claimed).
-- The shift itself is not changed: it stays on the poster's schedule.
-- NOT APPLIED. Runs only when Jordan names the ship.

CREATE OR REPLACE FUNCTION public.cancel_shift_offer(_offer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE o public.shift_offers; s record; is_poster boolean; is_mgr boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM shift_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0002'; END IF;
  SELECT ss.id, ss.user_id, sc.location_id INTO s
    FROM scheduled_shifts ss JOIN schedules sc ON sc.id = ss.schedule_id
    WHERE ss.id = o.shift_id FOR UPDATE OF ss;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift no longer exists' USING ERRCODE = 'P0002'; END IF;

  is_poster := o.offered_by_user_id = auth.uid();
  is_mgr := public._is_shift_manager_plus(auth.uid()) AND public.has_location_access(auth.uid(), s.location_id);
  IF NOT (is_poster OR is_mgr) THEN
    RAISE EXCEPTION 'Only the person who posted this shift or a manager at this store can cancel it' USING ERRCODE = '42501';
  END IF;

  IF o.status = 'cancelled' THEN RETURN; END IF; -- already cancelled: nothing to do
  IF o.status NOT IN ('available', 'claimed') THEN RAISE EXCEPTION 'This shift is no longer open'; END IF;
  IF public._shift_has_started(s.id) THEN RAISE EXCEPTION 'This shift has already started'; END IF;

  UPDATE shift_offers SET status = 'cancelled', updated_at = now() WHERE id = _offer_id;
END $function$;

REVOKE ALL ON FUNCTION public.cancel_shift_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_shift_offer(uuid) TO authenticated;
