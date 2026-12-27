-- Shift offer visibility fix (pool offers failing with
-- "new row violates row-level security policy for table shift_offers").
-- Jordan approved 12/27 8:21 AM PT: "Fix it now please."
--
-- Cause: 0174 changed the shift_offers SELECT policy to
--   USING (public._can_see_shift_offer(id, auth.uid()))
-- That STABLE SECURITY DEFINER helper looks the offer row up by id in shift_offers.
-- The app creates pool offers with INSERT ... RETURNING (supabase .insert().select()).
-- During INSERT ... RETURNING the SELECT policy is checked on the new row, and the
-- by-id lookup cannot see the row being inserted, so the check returns NULL and the
-- whole insert is rejected. Every pool offer from the app failed after 0174.
--
-- Fix: evaluate the SAME visibility rule from the new row's own columns
-- (shift_id, offer_target, offered_to_user_id, offered_by_user_id) through
-- public._can_see_shift_offer_cols, which never reads shift_offers.
-- Who can see what is unchanged:
--   pool   -> anyone with access to the shift's store
--   direct -> the current recipient, the offerer, or manager+ at the store
--   missing shift/schedule -> not visible (same as before)
-- Insert/update/delete policies are not changed.
-- shift_offer_claims and shift_offer_direct_history SELECT policies call
-- _can_see_shift_offer(offer_id) on the PARENT offer, which already exists, so they
-- do not have this bug and are left unchanged.
-- Undo: SHARED_WORKSPACE/undo/shift_offer_pool_visibility.down.sql

CREATE OR REPLACE FUNCTION public._can_see_shift_offer_cols(
  _shift_id uuid,
  _offer_target text,
  _offered_to_user_id uuid,
  _offered_by_user_id uuid,
  _user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN _offer_target IS DISTINCT FROM 'direct' THEN public.has_location_access(_user_id, sc.location_id)
    ELSE _offered_to_user_id = _user_id
      OR _offered_by_user_id = _user_id
      OR (public._is_shift_manager_plus(_user_id) AND public.has_location_access(_user_id, sc.location_id))
  END
  FROM scheduled_shifts ss
  JOIN schedules sc ON sc.id = ss.schedule_id
  WHERE ss.id = _shift_id
$function$;
REVOKE ALL ON FUNCTION public._can_see_shift_offer_cols(uuid, text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_see_shift_offer_cols(uuid, text, uuid, uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "Users can view shift offers at their locations" ON public.shift_offers;
CREATE POLICY "Users can view shift offers at their locations"
  ON public.shift_offers
  FOR SELECT
  TO authenticated
  USING (public._can_see_shift_offer_cols(shift_id, offer_target, offered_to_user_id, offered_by_user_id, auth.uid()));
