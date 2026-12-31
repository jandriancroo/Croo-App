-- Undo for supabase/migrations/20261227163000_shift_offer_pool_visibility.sql
-- Restores the 0174 shift_offers SELECT policy (by-id lookup) and drops the column helper.
-- Note: restoring the 0174 policy brings back the pool-offer INSERT ... RETURNING failure.

DROP POLICY IF EXISTS "Users can view shift offers at their locations" ON public.shift_offers;
CREATE POLICY "Users can view shift offers at their locations"
  ON public.shift_offers
  FOR SELECT
  TO authenticated
  USING (public._can_see_shift_offer(id, auth.uid()));

DROP FUNCTION IF EXISTS public._can_see_shift_offer_cols(uuid, text, uuid, uuid, uuid);
