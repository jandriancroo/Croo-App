-- 0166_time_off_request_overlaps  (Ryan, Dec 15 2026 — DRAFT, NOT applied; needs Andy security review)
-- RC-166 item 4: before a manager approves a time-off request, warn when it overlaps the person's OTHER time off
-- or their scheduled shifts at any of their stores (same org). Warn only; nothing is blocked.
-- REQUIRES 0162 (public.time_off_request_at_my_stores — the same visibility test 0163 store_info uses).
--
-- What this adds (NEW, read-only):
--   time_off_request_overlaps(_request_id uuid) — SECURITY DEFINER (reads the person's other requests and shifts
--   at stores the caller may not have RLS access to), STABLE, search_path public, pg_temp, EXECUTE: authenticated only.
--   Caller must be able to see the request: the requester, or admin / manager / scheduling_manager who
--   has_location_access to the request's store OR time_off_request_at_my_stores(requester, store) (same org).
--   Otherwise 0 rows. Returns at most 200 rows, one per overlapping DAY:
--     kind 'time_off': the person's other pending/approved requests on the same days, at stores in the request's
--       org or with no store (store name, type, status, partial-day times);
--     kind 'shift': the person's non-phantom, non-time-off scheduled shifts on those days at their current stores
--       in the request's org (store name, start/end time, 'published' or 'draft').
--   Shift times at the person's other stores are new information for a manager at this store (store names
--   were already shared by 0163). Flag for Andy.
--
-- Does NOT touch: any table, policy or trigger; payroll_hours; punch clock; kiosk anon policies; cross_location_shift_flags.
-- Idempotent: CREATE OR REPLACE.  Undo: SHARED_WORKSPACE/undo/0166_time_off_request_overlaps.down.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.time_off_request_overlaps(_request_id uuid)
RETURNS TABLE (
  kind text,
  location_id uuid,
  location_name text,
  overlap_date date,
  start_time time,
  end_time time,
  request_type text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH r AS (
    SELECT ar.id, ar.user_id, ar.location_id, sl.organization_id AS org,
           LEAST(ar.start_date, COALESCE(ar.end_date, ar.start_date)) AS rs,
           GREATEST(ar.start_date, COALESCE(ar.end_date, ar.start_date)) AS re
    FROM public.availability_requests ar
    LEFT JOIN public.locations sl ON sl.id = ar.location_id
    WHERE auth.uid() IS NOT NULL
      AND ar.id = _request_id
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
      AND GREATEST(ar.start_date, COALESCE(ar.end_date, ar.start_date))
          - LEAST(ar.start_date, COALESCE(ar.end_date, ar.start_date)) <= 400
  ),
  hits AS (
    SELECT 'time_off'::text AS kind, o.location_id, ol.name::text AS location_name, g::date AS overlap_date,
           o.start_time, o.end_time, o.request_type, o.status
    FROM r
    JOIN public.availability_requests o
      ON o.user_id = r.user_id AND o.id <> r.id AND o.status IN ('pending', 'approved')
     AND LEAST(o.start_date, COALESCE(o.end_date, o.start_date)) <= r.re
     AND GREATEST(o.start_date, COALESCE(o.end_date, o.start_date)) >= r.rs
    LEFT JOIN public.locations ol ON ol.id = o.location_id
    CROSS JOIN LATERAL generate_series(
      GREATEST(LEAST(o.start_date, COALESCE(o.end_date, o.start_date)), r.rs),
      LEAST(GREATEST(o.start_date, COALESCE(o.end_date, o.start_date)), r.re),
      interval '1 day') g
    WHERE o.location_id IS NULL OR (r.org IS NOT NULL AND ol.organization_id = r.org)
    UNION ALL
    SELECT 'shift'::text, l.id, l.name::text, s.shift_date, s.start_time, s.end_time, NULL::text,
           CASE WHEN COALESCE(sc.is_published, false) THEN 'published' ELSE 'draft' END
    FROM r
    JOIN public.scheduled_shifts s ON s.user_id = r.user_id AND s.shift_date BETWEEN r.rs AND r.re
    JOIN public.schedules sc ON sc.id = s.schedule_id
    JOIN public.locations l ON l.id = sc.location_id
    JOIN public.user_locations ul ON ul.user_id = r.user_id AND ul.location_id = l.id
    WHERE r.org IS NOT NULL AND l.organization_id = r.org
      AND NOT COALESCE(s.is_phantom, false)
      AND NOT COALESCE(s.is_time_off, false)
  )
  SELECT * FROM hits
  ORDER BY overlap_date, kind, location_name, start_time
  LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.time_off_request_overlaps(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.time_off_request_overlaps(uuid) TO authenticated;

COMMIT;
