-- 0165_paid_time_off_save_check  (Ryan, Dec 15 2026 — DRAFT, NOT applied; needs Andy security review)
-- RC-166 item 3 + 8: the 0164 eligibility rule is checked again when a PAID request is saved, and an org admin
-- can override it only with a reason; every override is logged. REQUIRES 0164 (_paid_time_off_date_eligible).
-- Does not need 0162 / 0163.
--
-- What this adds (all NEW):
--   1) Table paid_time_off_overrides (audit). RLS on. No client writes: REVOKE ALL from PUBLIC/anon/authenticated,
--      GRANT SELECT to authenticated, ALL to service_role. Rows are written only by the trigger below.
--      SELECT policy: the admin who did it, or a manager-or-higher (has_role 'manager') with has_location_access
--      to the request's store. Reason is capped at 500 characters (CHECK).
--   2) _paid_time_off_can_override(_actor, _location_id) boolean: super admin; or has_role 'org_admin' (org admin or
--      super admin) with has_location_access to the store; or organization_members admin (is_org_admin) of the
--      store's org. SECURITY INVOKER, internal (EXECUTE revoked from PUBLIC/anon/authenticated).
--   3) Trigger function enforce_paid_time_off_eligibility() — SECURITY DEFINER, search_path public, pg_temp,
--      EXECUTE revoked from PUBLIC/anon/authenticated — bound as
--      trg_paid_time_off_eligibility BEFORE INSERT OR UPDATE OF user_id, location_id, request_type, start_date, end_date
--      ON availability_requests. Runs only for request_type paid / vacation / sick (the types payroll counts) with a
--      status other than denied / withdrawn, on INSERT, or on UPDATE when one of those columns actually changed
--      (so approving / denying existing requests is never blocked). Skipped when auth.uid() is NULL (service role /
--      back-end jobs). Every day start..end must be eligible at NEW.location_id (per day, so a request that spans
--      two pay periods needs a qualifying shift in each). Otherwise it raises 23514 with the store and dates,
--      unless the transaction carries an override reason (set only by submit_paid_time_off_override below) AND
--      the caller passes _paid_time_off_can_override; then it writes one paid_time_off_overrides row
--      (request, employee, store, who, when, why, the ineligible dates, on_behalf, insert/update).
--      Creating a request for someone else through the override function is logged too, even when every day qualifies.
--   4) submit_paid_time_off_override(...) RETURNS uuid — SECURITY DEFINER (needed to insert for another person past
--      the "Users can create availability requests at their locations" policy), search_path public, pg_temp,
--      EXECUTE: authenticated only. Caller must pass _paid_time_off_can_override for the store; reason 1-500 chars;
--      the person must be assigned to that store (user_locations). Inserts ONE pending paid request
--      (status forced to pending, request_type forced to paid); the trigger above logs it.
--
-- Does NOT touch: existing availability_requests policies or triggers (0155 / 0162 chain, duplicate check),
--   payroll_hours / pay math, punch clock, kiosk "Anon can read ... for kiosk" policies, cross_location_shift_flags.
-- Idempotent: CREATE TABLE / INDEX IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS before CREATE.
-- Undo: SHARED_WORKSPACE/undo/0165_paid_time_off_save_check.down.sql

BEGIN;

-- 1) Override audit
CREATE TABLE IF NOT EXISTS public.paid_time_off_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  location_id uuid,
  overridden_by uuid NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  ineligible_dates date[] NOT NULL DEFAULT '{}',
  on_behalf boolean NOT NULL DEFAULT false,
  action text NOT NULL CHECK (action IN ('insert', 'update')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS paid_time_off_overrides_request_idx ON public.paid_time_off_overrides (request_id);
CREATE INDEX IF NOT EXISTS paid_time_off_overrides_location_idx ON public.paid_time_off_overrides (location_id, created_at DESC);

ALTER TABLE public.paid_time_off_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paid_time_off_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.paid_time_off_overrides TO authenticated;
GRANT ALL ON public.paid_time_off_overrides TO service_role;

DROP POLICY IF EXISTS "Paid time off overrides readable by the admin or store managers" ON public.paid_time_off_overrides;
CREATE POLICY "Paid time off overrides readable by the admin or store managers"
  ON public.paid_time_off_overrides
  FOR SELECT
  TO authenticated
  USING (
    overridden_by = auth.uid()
    OR (public.has_role(auth.uid(), 'manager'::app_role) AND public.has_location_access(auth.uid(), location_id))
  );

-- 2) Who may override
CREATE OR REPLACE FUNCTION public._paid_time_off_can_override(_actor uuid, _location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT _actor IS NOT NULL AND _location_id IS NOT NULL AND (
    public.is_super_admin(_actor)
    OR (public.has_role(_actor, 'org_admin'::app_role) AND public.has_location_access(_actor, _location_id))
    OR EXISTS (SELECT 1 FROM public.locations l
               WHERE l.id = _location_id AND l.organization_id IS NOT NULL
                 AND public.is_org_admin(_actor, l.organization_id))
  );
$$;
REVOKE ALL ON FUNCTION public._paid_time_off_can_override(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 3) Save check
CREATE OR REPLACE FUNCTION public.enforce_paid_time_off_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _actor uuid := auth.uid();
  _lo date;
  _hi date;
  _bad date[];
  _reason text;
  _store text;
BEGIN
  IF NEW.request_type IS NULL OR NEW.request_type NOT IN ('paid', 'vacation', 'sick') THEN
    RETURN NEW;                                    -- unpaid: person-level, never checked
  END IF;
  IF NEW.status IN ('denied', 'withdrawn') THEN
    RETURN NEW;                                    -- never counted as paid hours
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.request_type IS NOT DISTINCT FROM OLD.request_type
     AND NEW.start_date IS NOT DISTINCT FROM OLD.start_date
     AND NEW.end_date IS NOT DISTINCT FROM OLD.end_date
     AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     -- Andy (security review): reopening a denied/withdrawn paid request (flip to pending/approved) is checked in full.
     AND NOT (OLD.status IN ('denied', 'withdrawn') AND NEW.status NOT IN ('denied', 'withdrawn')) THEN
    RETURN NEW;                            -- status-only decisions (approve/deny/withdraw) are never blocked
  END IF;
  IF _actor IS NULL THEN
    RETURN NEW;                                    -- service role / back-end jobs
  END IF;
  IF NEW.location_id IS NULL THEN
    RAISE EXCEPTION 'Paid time off must be tied to a store' USING ERRCODE = '23514';
  END IF;

  _lo := LEAST(NEW.start_date, COALESCE(NEW.end_date, NEW.start_date));
  _hi := GREATEST(NEW.start_date, COALESCE(NEW.end_date, NEW.start_date));
  IF _hi - _lo > 400 THEN
    RAISE EXCEPTION 'A paid time-off request can cover at most 400 days' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(g::date ORDER BY g)
    INTO _bad
    FROM generate_series(_lo, _hi, interval '1 day') g
   WHERE NOT public._paid_time_off_date_eligible(NEW.user_id, NEW.location_id, g::date);

  _reason := NULLIF(btrim(COALESCE(current_setting('croo.pto_override_reason', true), '')), '');

  IF _bad IS NULL AND (_reason IS NULL OR NEW.user_id = _actor) THEN
    RETURN NEW;                                    -- every day qualifies; nothing to log
  END IF;

  IF _bad IS NOT NULL AND _reason IS NULL THEN
    SELECT l.name INTO _store FROM public.locations l WHERE l.id = NEW.location_id;
    RAISE EXCEPTION 'Not eligible for paid time off at % on %: no published shift for this person at that store in the same pay period.',
      COALESCE(_store, 'this store'),
      (SELECT string_agg(to_char(x, 'Mon FMDD, YYYY'), '; ' ORDER BY x) FROM unnest(_bad) x)
      USING ERRCODE = '23514', HINT = 'An org admin can override this with a reason.';
  END IF;

  IF NOT public._paid_time_off_can_override(_actor, NEW.location_id) THEN
    RAISE EXCEPTION 'Only an org admin can override paid time off eligibility' USING ERRCODE = '42501';
  END IF;
  IF char_length(_reason) > 500 THEN
    RAISE EXCEPTION 'Override reason is limited to 500 characters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.paid_time_off_overrides
    (request_id, employee_id, location_id, overridden_by, reason, ineligible_dates, on_behalf, action)
  VALUES
    (NEW.id, NEW.user_id, NEW.location_id, _actor, _reason, COALESCE(_bad, '{}'::date[]), NEW.user_id <> _actor, lower(TG_OP));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_paid_time_off_eligibility() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_paid_time_off_eligibility ON public.availability_requests;
CREATE TRIGGER trg_paid_time_off_eligibility
  BEFORE INSERT OR UPDATE OF user_id, location_id, request_type, start_date, end_date, status
  ON public.availability_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_paid_time_off_eligibility();

-- 4) Org admin override / create on someone's behalf
CREATE OR REPLACE FUNCTION public.submit_paid_time_off_override(
  _user_id uuid,
  _location_id uuid,
  _time_scope text,
  _start_date date,
  _end_date date,
  _start_time time,
  _end_time time,
  _hours_requested numeric,
  _notes text,
  _reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _actor uuid := auth.uid();
  _r text := NULLIF(btrim(COALESCE(_reason, '')), '');
  _id uuid;
BEGIN
  IF _actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public._paid_time_off_can_override(_actor, _location_id) THEN
    RAISE EXCEPTION 'Only an org admin can override paid time off eligibility' USING ERRCODE = '42501';
  END IF;
  IF _r IS NULL THEN RAISE EXCEPTION 'A reason is required to override' USING ERRCODE = '22023'; END IF;
  IF char_length(_r) > 500 THEN RAISE EXCEPTION 'Override reason is limited to 500 characters' USING ERRCODE = '22023'; END IF;
  IF _user_id IS NULL OR _start_date IS NULL THEN RAISE EXCEPTION 'A person and a start date are required' USING ERRCODE = '22023'; END IF;
  IF _time_scope IS NULL OR _time_scope NOT IN ('multi_day', 'full_day', 'partial_day') THEN
    RAISE EXCEPTION 'Unknown time period' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = _user_id AND ul.location_id = _location_id) THEN
    RAISE EXCEPTION 'That person is not assigned to this store' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('croo.pto_override_reason', _r, true);
  INSERT INTO public.availability_requests
    (user_id, location_id, request_type, time_scope, start_date, end_date, start_time, end_time, hours_requested, notes, status)
  VALUES
    (_user_id, _location_id, 'paid', _time_scope, _start_date,
     CASE WHEN _time_scope = 'multi_day' THEN COALESCE(_end_date, _start_date) ELSE _start_date END,
     CASE WHEN _time_scope = 'partial_day' THEN _start_time END,
     CASE WHEN _time_scope = 'partial_day' THEN _end_time END,
     GREATEST(COALESCE(_hours_requested, 0), 0), NULLIF(btrim(COALESCE(_notes, '')), ''), 'pending')
  RETURNING id INTO _id;
  PERFORM set_config('croo.pto_override_reason', '', true);
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_paid_time_off_override(uuid, uuid, text, date, date, time, time, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_paid_time_off_override(uuid, uuid, text, date, date, time, time, numeric, text, text) TO authenticated;

COMMIT;
