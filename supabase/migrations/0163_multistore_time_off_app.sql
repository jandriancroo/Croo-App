-- 0163_multistore_time_off_app  (Ryan, Dec 15 2026 — DRAFT, NOT applied; needs Andy security re-review)
-- RC-147 app support for multi-store time off. REQUIRES 0162 (uses public.time_off_request_at_my_stores and
-- public.time_off_request_decisions). Apply 0162 first, then this file.
--
-- What this adds / changes:
--   1) withdraw_availability_request: DROP of the 1-arg version + CREATE of a 2-arg version
--      (_request_id uuid, _decision_location_id uuid DEFAULT NULL). Who may withdraw:
--        * requester: own PENDING request (unchanged), or
--        * shift_manager or higher (unchanged role floor) who has access to the submitted-from store (unchanged)
--          OR manages a store the requester is currently assigned to in the SAME org
--          (NEW, via time_off_request_at_my_stores, which carries the same-org check).
--      Optional _decision_location_id is recorded as the store acted from ONLY when the caller has access to it.
--      search_path now public, pg_temp (was public).
--   2) decide_time_off_request(_request_id, _status, _decision_location_id, _denial_reason): NEW, SECURITY INVOKER.
--      Approve / deny through the caller's own RLS (0162 UPDATE policy) and the 0155 approval-chain trigger,
--      after setting croo.decision_location_id for this transaction only, and only when the caller has access
--      to that store. The audit trigger from 0162 checks access again before trusting it.
--   3) time_off_request_store_info(_request_ids uuid[]): NEW, read-only, SECURITY DEFINER. For requests the
--      caller may see (requester, or admin / manager / scheduling_manager at the submitted store or at a store
--      the requester works at in the same org — the same test as the 0162 audit-table policy), returns:
--      submitted store name, latest approve/deny decision (who, which store, when) and blackout dates that
--      fall inside the request at ANY of the requester's current stores in the same org. Max 500 ids per call.
--
-- Does NOT touch: availability_requests policies, 0155 / 0162 triggers, cross_location_shift_flags,
--   "Anon can read ... for kiosk" policies, payroll / payroll_hours / paid-time-off counting, punch clock.
-- Idempotent: DROP FUNCTION IF EXISTS for the old signature, CREATE OR REPLACE for the rest.
-- Undo: SHARED_WORKSPACE/undo/0163_multistore_time_off_app.down.sql

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Withdraw from any of the requester's stores (same org)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.withdraw_availability_request(uuid);

CREATE OR REPLACE FUNCTION public.withdraw_availability_request(_request_id uuid, _decision_location_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r public.availability_requests;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO r FROM public.availability_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF r.status = 'withdrawn' THEN RETURN; END IF;
  IF NOT (
    (r.user_id = auth.uid() AND r.status = 'pending')
    OR (
      public.has_role_or_higher(auth.uid(), 'shift_manager')
      AND (
        public.has_location_access(auth.uid(), r.location_id)
        OR public.time_off_request_at_my_stores(r.user_id, r.location_id)   -- same-org check inside
      )
    )
  ) THEN
    RAISE EXCEPTION 'You don''t have permission to withdraw this request';
  END IF;

  -- Store acted from (audit only). Transaction-local; only a store the caller can access.
  IF _decision_location_id IS NOT NULL AND public.has_location_access(auth.uid(), _decision_location_id) THEN
    PERFORM set_config('croo.decision_location_id', _decision_location_id::text, true);
  ELSE
    PERFORM set_config('croo.decision_location_id', '', true);
  END IF;

  UPDATE public.availability_requests
     SET status_before_withdraw = status, status = 'withdrawn', withdrawn_at = now(), withdrawn_by = auth.uid()
   WHERE id = _request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.withdraw_availability_request(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_availability_request(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) Approve / deny with the store acted from
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decide_time_off_request(
  _request_id uuid,
  _status text,
  _decision_location_id uuid DEFAULT NULL,
  _denial_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE _n integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF _status IS NULL OR _status NOT IN ('approved', 'denied') THEN
    RAISE EXCEPTION 'Status must be approved or denied' USING ERRCODE = '22023';
  END IF;

  IF _decision_location_id IS NOT NULL AND public.has_location_access(auth.uid(), _decision_location_id) THEN
    PERFORM set_config('croo.decision_location_id', _decision_location_id::text, true);
  ELSE
    PERFORM set_config('croo.decision_location_id', '', true);
  END IF;

  -- Runs as the caller: availability_requests UPDATE policy (0162) + approval-chain trigger (0155/0162) apply.
  UPDATE public.availability_requests
     SET status = _status,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         denial_reason = CASE WHEN _status = 'denied' THEN NULLIF(btrim(COALESCE(_denial_reason, '')), '')
                              ELSE denial_reason END
   WHERE id = _request_id;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN
    RAISE EXCEPTION 'Request not found or you cannot update it' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_time_off_request(uuid, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_time_off_request(uuid, text, uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) Read-only store info for request cards (store names, decision, blackouts)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.time_off_request_store_info(_request_ids uuid[])
RETURNS TABLE (
  request_id uuid,
  submitted_location_id uuid,
  submitted_location_name text,
  decided_action text,
  decided_by_name text,
  decision_location_id uuid,
  decision_location_name text,
  decided_at timestamptz,
  blackouts jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH vis AS (
    SELECT ar.id, ar.user_id, ar.location_id, ar.status, ar.start_date, ar.end_date
    FROM public.availability_requests ar
    WHERE auth.uid() IS NOT NULL
      AND ar.id = ANY ((COALESCE(_request_ids, '{}'::uuid[]))[1:500])
      AND (
        ar.user_id = auth.uid()
        OR (
          (public.is_super_admin(auth.uid())
           OR public.has_role(auth.uid(), 'admin'::app_role)
           OR public.has_role(auth.uid(), 'manager'::app_role)
           OR public.has_role(auth.uid(), 'scheduling_manager'::app_role))
          AND (
            public.has_location_access(auth.uid(), ar.location_id)
            OR public.time_off_request_at_my_stores(ar.user_id, ar.location_id)
          )
        )
      )
  )
  SELECT
    v.id,
    v.location_id,
    sl.name::text,
    d.action,
    dp.full_name::text,
    d.decision_location_id,
    dl.name::text,
    d.decided_at,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('location_id', l.id, 'location_name', l.name, 'dates', b.dates) ORDER BY l.name)
      FROM public.user_locations ul
      JOIN public.locations l ON l.id = ul.location_id
      JOIN public.location_settings ls ON ls.location_id = l.id
      CROSS JOIN LATERAL (
        SELECT array_agg(x ORDER BY x) AS dates
        FROM unnest(ls.blackout_dates) AS x
        WHERE x::date BETWEEN v.start_date AND COALESCE(v.end_date, v.start_date)   -- works for date[] (live) and text[]
      ) b
      WHERE ul.user_id = v.user_id
        AND sl.organization_id IS NOT NULL
        AND l.organization_id = sl.organization_id                                       -- same org only
        AND b.dates IS NOT NULL
    ), '[]'::jsonb)
  FROM vis v
  LEFT JOIN public.locations sl ON sl.id = v.location_id
  LEFT JOIN LATERAL (
    SELECT t.action, t.decided_by, t.decision_location_id, t.decided_at
    FROM public.time_off_request_decisions t
    WHERE t.request_id = v.id AND t.action IN ('approved', 'denied') AND t.action = v.status
    ORDER BY t.decided_at DESC
    LIMIT 1
  ) d ON true
  LEFT JOIN public.profiles dp ON dp.id = d.decided_by
  LEFT JOIN public.locations dl ON dl.id = d.decision_location_id;
$$;
REVOKE ALL ON FUNCTION public.time_off_request_store_info(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.time_off_request_store_info(uuid[]) TO authenticated;

COMMIT;
