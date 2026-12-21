-- Undo 0163 multi-store time-off app support (Ryan, Dec 15 2026).
-- Restores the 1-arg withdraw_availability_request exactly as it was before 0163
-- (supabase/migrations/20260924175244_*.sql) and drops the two new functions. No data changes.
BEGIN;
DROP FUNCTION IF EXISTS public.time_off_request_store_info(uuid[]);
DROP FUNCTION IF EXISTS public.decide_time_off_request(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.withdraw_availability_request(uuid, uuid);

CREATE OR REPLACE FUNCTION public.withdraw_availability_request(_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.availability_requests;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO r FROM public.availability_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF r.status = 'withdrawn' THEN RETURN; END IF;
  IF NOT (
    (r.user_id = auth.uid() AND r.status = 'pending')
    OR (public.has_location_access(auth.uid(), r.location_id) AND public.has_role_or_higher(auth.uid(), 'shift_manager'))
  ) THEN
    RAISE EXCEPTION 'You don''t have permission to withdraw this request';
  END IF;
  UPDATE public.availability_requests
     SET status_before_withdraw = status, status = 'withdrawn', withdrawn_at = now(), withdrawn_by = auth.uid()
   WHERE id = _request_id;
END; $$;
REVOKE ALL ON FUNCTION public.withdraw_availability_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_availability_request(uuid) TO authenticated;
COMMIT;
