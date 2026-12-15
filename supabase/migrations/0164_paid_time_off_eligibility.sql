-- 0164_paid_time_off_eligibility  (Ryan, Dec 15 2026 — DRAFT, NOT applied; needs Andy security review)
-- RC-166 paid time off eligibility (Jordan, Dec 15 2026 call):
--   A paid time-off date D is eligible at store S for person P when P had ANY published shift at S inside
--   the pay period (S's own labor_rules.pay_period_type / pay_period_start_date, read when asked) that
--   contains D. "Published shift" = any of:
--     a) a current scheduled_shifts row on a schedule with is_published = true,
--     b) a schedule_change_log shift entry with week_live = true (old_shift_data and/or new_shift_data),
--        so shifts later removed or reassigned still count; entries with week_live = false (draft weeks)
--        and entries that were undone (undone_at IS NOT NULL) do not count,
--     c) a shift in schedules.original_shifts_snapshot (saved at the first publish).
--   Phantom and time-off shifts never count.
--
-- Standalone: needs no other draft migration (0162 / 0163 not required).
--
-- What this adds (all NEW, nothing existing is changed):
--   1) _pay_period_bounds(_type, _anchor, _d): IMMUTABLE pure date math, the SQL copy of the period rules in
--      src/lib/payPeriods/payPeriods.ts (weekly / biweekly from the anchor, default anchor 2025-11-03 and
--      default type biweekly; semimonthly 1-15 / 16-end; monthly). A PGlite test checks it against
--      buildPayPeriods for every day of 2026 and several configs. EXECUTE revoked from PUBLIC/anon/authenticated.
--   2) _store_pay_period(_location_id, _d): reads that store's labor_rules row. SECURITY INVOKER, internal
--      (EXECUTE revoked from PUBLIC/anon/authenticated); only called from the definer functions below.
--   3) _paid_time_off_published_shift_dates(_user_id, _location_id, _from, _to): dates with a published shift
--      (rules a-c above). SECURITY INVOKER, internal (EXECUTE revoked from PUBLIC/anon/authenticated).
--   4) _paid_time_off_date_eligible(_user_id, _location_id, _d) boolean. SECURITY INVOKER, internal.
--      0165's save trigger uses this, so the screen and the save check run the same rule.
--   5) paid_time_off_eligible_dates(_user_id, _from, _to): SECURITY DEFINER (reads other people's
--      schedule log / shifts / user_locations past RLS), search_path public, pg_temp. Returns one row per
--      (store, eligible date) for the person's current stores (user_locations).
--      Caller: the person themself (all their stores), or a manager-or-higher (has_role 'manager') —
--      rows only for stores the caller has_location_access to. Anyone else gets 0 rows.
--      Range: _to >= _from and at most 400 days, else an error. EXECUTE: authenticated only.
--
-- Does NOT touch: availability_requests or its policies/triggers, payroll_hours / pay math, punch clock,
--   kiosk "Anon can read ... for kiosk" policies, cross_location_shift_flags, schedule_change_log writes.
-- Idempotent: CREATE OR REPLACE only.
-- Undo: SHARED_WORKSPACE/undo/0164_paid_time_off_eligibility.down.sql

BEGIN;

-- 1) Pay period that contains _d (pure math; mirrors src/lib/payPeriods/payPeriods.ts)
CREATE OR REPLACE FUNCTION public._pay_period_bounds(_type text, _anchor date, _d date,
  OUT period_start date, OUT period_end date)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    CASE
      WHEN _type = 'semimonthly' THEN
        CASE WHEN extract(day FROM _d) <= 15 THEN date_trunc('month', _d)::date
             ELSE (date_trunc('month', _d)::date + 15) END
      WHEN _type = 'monthly' THEN date_trunc('month', _d)::date
      ELSE COALESCE(_anchor, DATE '2025-11-03')
           + (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END)
             * floor((_d - COALESCE(_anchor, DATE '2025-11-03'))::numeric / (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END))::int
    END,
    CASE
      WHEN _type = 'semimonthly' THEN
        CASE WHEN extract(day FROM _d) <= 15 THEN date_trunc('month', _d)::date + 14
             ELSE (date_trunc('month', _d) + interval '1 month - 1 day')::date END
      WHEN _type = 'monthly' THEN (date_trunc('month', _d) + interval '1 month - 1 day')::date
      ELSE COALESCE(_anchor, DATE '2025-11-03')
           + (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END)
             * floor((_d - COALESCE(_anchor, DATE '2025-11-03'))::numeric / (CASE WHEN _type = 'weekly' THEN 7 ELSE 14 END))::int
           + (CASE WHEN _type = 'weekly' THEN 6 ELSE 13 END)
    END;
$$;
REVOKE ALL ON FUNCTION public._pay_period_bounds(text, date, date) FROM PUBLIC, anon, authenticated;

-- 2) A store's pay period for _d, from its live labor_rules row (defaults when there is none)
CREATE OR REPLACE FUNCTION public._store_pay_period(_location_id uuid, _d date,
  OUT period_start date, OUT period_end date)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT b.period_start, b.period_end
  FROM (SELECT 1) one
  LEFT JOIN public.labor_rules lr ON lr.location_id = _location_id
  CROSS JOIN LATERAL public._pay_period_bounds(COALESCE(lr.pay_period_type, 'biweekly'), lr.pay_period_start_date, _d) b
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._store_pay_period(uuid, date) FROM PUBLIC, anon, authenticated;

-- 3) Dates in [_from, _to] on which _user_id had a published shift at _location_id
CREATE OR REPLACE FUNCTION public._paid_time_off_published_shift_dates(_user_id uuid, _location_id uuid, _from date, _to date)
RETURNS SETOF date
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  -- a) current shifts on published schedules
  SELECT s.shift_date
  FROM public.scheduled_shifts s
  JOIN public.schedules sc ON sc.id = s.schedule_id
  WHERE sc.location_id = _location_id
    AND COALESCE(sc.is_published, false)
    AND s.user_id = _user_id
    AND NOT COALESCE(s.is_phantom, false)
    AND NOT COALESCE(s.is_time_off, false)
    AND s.shift_date BETWEEN _from AND _to
  UNION
  -- b) change-log entries written while the week was live (covers removed / reassigned shifts)
  SELECT (x.d ->> 'shift_date')::date
  FROM public.schedule_change_log l
  JOIN public.schedules sc ON sc.id = l.schedule_id
  CROSS JOIN LATERAL (VALUES (l.old_shift_data), (l.new_shift_data)) AS x(d)
  WHERE sc.location_id = _location_id
    AND sc.week_start_date <= _to AND sc.week_end_date >= _from
    AND l.week_live
    AND l.undone_at IS NULL
    AND l.change_type IN ('added', 'removed', 'reassigned', 'time_changed', 'date_changed', 'details_changed')
    AND x.d IS NOT NULL
    AND x.d ->> 'user_id' = _user_id::text
    AND NOT COALESCE((x.d ->> 'is_phantom')::boolean, false)
    AND NOT COALESCE((x.d ->> 'is_time_off')::boolean, false)
    AND (x.d ->> 'shift_date')::date BETWEEN _from AND _to
  UNION
  -- c) the original published version of the week
  SELECT (e ->> 'shift_date')::date
  FROM public.schedules sc
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(sc.original_shifts_snapshot) = 'array' THEN sc.original_shifts_snapshot ELSE '[]'::jsonb END) AS e
  WHERE sc.location_id = _location_id
    AND sc.week_start_date <= _to AND sc.week_end_date >= _from
    AND e ->> 'user_id' = _user_id::text
    AND NOT COALESCE((e ->> 'is_phantom')::boolean, false)
    AND NOT COALESCE((e ->> 'is_time_off')::boolean, false)
    AND (e ->> 'shift_date')::date BETWEEN _from AND _to;
$$;
REVOKE ALL ON FUNCTION public._paid_time_off_published_shift_dates(uuid, uuid, date, date) FROM PUBLIC, anon, authenticated;

-- 4) One date at one store (used by the 0165 save check)
CREATE OR REPLACE FUNCTION public._paid_time_off_date_eligible(_user_id uuid, _location_id uuid, _d date)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT _user_id IS NOT NULL AND _location_id IS NOT NULL AND _d IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public._store_pay_period(_location_id, _d) p
       CROSS JOIN LATERAL public._paid_time_off_published_shift_dates(_user_id, _location_id, p.period_start, p.period_end) sd
     );
$$;
REVOKE ALL ON FUNCTION public._paid_time_off_date_eligible(uuid, uuid, date) FROM PUBLIC, anon, authenticated;

-- 5) Eligible dates per store for the request form
CREATE OR REPLACE FUNCTION public.paid_time_off_eligible_dates(_user_id uuid, _from date, _to date)
RETURNS TABLE (location_id uuid, location_name text, eligible_date date, period_start date, period_end date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _me uuid := auth.uid();
  _self boolean;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF _user_id IS NULL OR _from IS NULL OR _to IS NULL OR _to < _from THEN
    RAISE EXCEPTION 'A person and a valid date range are required' USING ERRCODE = '22023';
  END IF;
  IF _to - _from > 400 THEN
    RAISE EXCEPTION 'Date range is limited to 400 days' USING ERRCODE = '22023';
  END IF;
  _self := (_user_id = _me);
  IF NOT _self AND NOT public.has_role(_me, 'manager'::app_role) THEN
    RETURN;                                          -- not the person, not a manager: nothing
  END IF;

  RETURN QUERY
  WITH stores AS (
    SELECT l.id, l.name::text AS name
    FROM public.user_locations ul
    JOIN public.locations l ON l.id = ul.location_id
    WHERE ul.user_id = _user_id
      AND (_self OR public.has_location_access(_me, l.id))
  ),
  days AS (
    SELECT st.id AS loc, st.name, g::date AS d, p.period_start AS ps, p.period_end AS pe
    FROM stores st
    CROSS JOIN generate_series(_from, _to, interval '1 day') g
    CROSS JOIN LATERAL public._store_pay_period(st.id, g::date) p
  ),
  periods AS (
    SELECT DISTINCT loc, ps, pe FROM days
  ),
  ok AS (
    SELECT pr.loc, pr.ps
    FROM periods pr
    WHERE EXISTS (SELECT 1 FROM public._paid_time_off_published_shift_dates(_user_id, pr.loc, pr.ps, pr.pe))
  )
  SELECT dy.loc, dy.name, dy.d, dy.ps, dy.pe
  FROM days dy
  JOIN ok ON ok.loc = dy.loc AND ok.ps = dy.ps
  ORDER BY dy.name, dy.d;
END;
$$;
REVOKE ALL ON FUNCTION public.paid_time_off_eligible_dates(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paid_time_off_eligible_dates(uuid, date, date) TO authenticated;

COMMIT;
