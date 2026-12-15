-- 0162_multistore_time_off_requests  (Ryan, Dec 15 2026 — DRAFT for Jordan's review, NOT applied)
-- RC-147 multi-store time-off. Jordan's design (Dec 15, replaces the covered_location_ids plan):
--   * One row per person per time-off window, keyed on availability_requests.user_id (already true:
--     prevent_duplicate_availability_requests already blocks overlapping requests per user_id across stores).
--   * No per-row list of stores. location_id stays as "submitted from" (already nullable).
--   * Which stores a request covers = the requester's CURRENT store assignments in public.user_locations,
--     worked out at read time.
--   * First qualified decision stamps the single row once and counts at every covered store.
--   * Every approve / deny / withdraw / change writes a who / where / what / when audit row.
--
-- Blackout + cutoff rule (documented only; enforced by app / function code, not here):
--   if ANY store the requester is currently assigned to has a blackout date in the window, show the
--   warning; the STRICTEST cutoff among those stores applies (enabled beats disabled; more days before
--   beats fewer; earlier cutoff time beats later).
--
-- Existing rows: one row per request already, nothing to backfill.
-- Does NOT touch: "Anon can read ... for kiosk" policies, cross_location_shift_flags, 0155 triggers,
--   withdraw_availability_request, punch clock / pay.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE / INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION,
-- DROP ... IF EXISTS before CREATE for triggers and policies.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Audit trail table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.time_off_request_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.availability_requests(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('approved', 'denied', 'withdrawn', 'changed')),
  from_status text,
  to_status text,
  decided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,  -- NULL only for service role / jobs
  decided_as_role text,            -- actor's highest role at the time ("manager capacity")
  decision_location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,  -- store acted from
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS time_off_request_decisions_request_idx
  ON public.time_off_request_decisions (request_id, decided_at);
CREATE INDEX IF NOT EXISTS time_off_request_decisions_location_idx
  ON public.time_off_request_decisions (decision_location_id);

COMMENT ON TABLE public.time_off_request_decisions IS
  'Append-only audit of time-off decisions (approve, deny, withdraw, change). Written by trigger on availability_requests.';
COMMENT ON COLUMN public.time_off_request_decisions.decision_location_id IS
  'Store the actor decided from. Taken from the optional transaction setting croo.decision_location_id when the app sets it and the actor can access that store; otherwise the request''s submitted-from store (location_id).';

ALTER TABLE public.time_off_request_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.time_off_request_decisions FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.time_off_request_decisions FROM authenticated;
GRANT SELECT ON public.time_off_request_decisions TO authenticated;
GRANT ALL ON public.time_off_request_decisions TO service_role;

-- ---------------------------------------------------------------------------
-- 2) Read helper: does the viewer manage any store the requester is currently assigned to,
--    in the SAME organization as the store the request was submitted from? A request with a NULL
--    location_id gets no cross-store visibility.
--    SECURITY DEFINER so it can read user_locations regardless of that table's RLS.
--    Viewer is always auth.uid(); no viewer id parameter.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.time_off_request_at_my_stores(_requester_id uuid, _request_location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
     AND _requester_id IS NOT NULL
     AND _request_location_id IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.user_locations ul
       JOIN public.locations l ON l.id = ul.location_id
       JOIN public.locations req ON req.id = _request_location_id
       WHERE ul.user_id = _requester_id
         AND l.organization_id = req.organization_id   -- same org as the store the request was submitted from
         AND (
           public.is_super_admin(auth.uid())
           OR EXISTS (SELECT 1 FROM public.user_locations me
                      WHERE me.user_id = auth.uid() AND me.location_id = ul.location_id)
           OR EXISTS (SELECT 1 FROM public.organization_members om
                      WHERE om.user_id = auth.uid()
                        AND om.organization_id = l.organization_id
                        AND om.org_role = 'admin')
         )
     );
$$;
REVOKE ALL ON FUNCTION public.time_off_request_at_my_stores(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.time_off_request_at_my_stores(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) Audit writer (trigger). Logs approve / deny / withdraw / status change / manager edit.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_time_off_request_decision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _action text;
  _actor uuid := auth.uid();
  _role text;
  _loc uuid;
  _setting text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Only a request created already decided (e.g. manager-entered approved time off) is a decision.
    IF NEW.status NOT IN ('approved', 'denied') THEN RETURN NEW; END IF;
    _action := NEW.status;
  ELSE
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      _action := CASE NEW.status
                   WHEN 'approved' THEN 'approved'
                   WHEN 'denied' THEN 'denied'
                   WHEN 'withdrawn' THEN 'withdrawn'
                   ELSE 'changed'          -- e.g. denied -> pending (resubmit)
                 END;
    ELSIF NEW.edited_at IS DISTINCT FROM OLD.edited_at
       OR NEW.start_date IS DISTINCT FROM OLD.start_date
       OR NEW.end_date IS DISTINCT FROM OLD.end_date
       OR NEW.start_time IS DISTINCT FROM OLD.start_time
       OR NEW.end_time IS DISTINCT FROM OLD.end_time
       OR NEW.request_type IS DISTINCT FROM OLD.request_type THEN
      _action := 'changed';
    ELSE
      RETURN NEW;
    END IF;
  END IF;

  IF _actor IS NULL THEN
    _actor := CASE WHEN _action = 'withdrawn' THEN NEW.withdrawn_by
                   WHEN _action = 'changed' THEN COALESCE(NEW.edited_by, NEW.reviewed_by)
                   ELSE NEW.reviewed_by END;
  END IF;

  SELECT ur.role::text INTO _role
  FROM public.user_roles ur
  WHERE ur.user_id = _actor
  ORDER BY public.availability_approval_role_rank(ur.role)
  LIMIT 1;

  -- Store acted from: optional app-set transaction setting, only if the actor can access it.
  _setting := NULLIF(current_setting('croo.decision_location_id', true), '');
  IF _setting IS NOT NULL AND _actor IS NOT NULL THEN
    BEGIN
      IF public.has_location_access(_actor, _setting::uuid) THEN
        _loc := _setting::uuid;
      END IF;
    EXCEPTION WHEN invalid_text_representation THEN
      _loc := NULL;
    END;
  END IF;
  _loc := COALESCE(_loc, NEW.location_id);

  INSERT INTO public.time_off_request_decisions
    (request_id, action, from_status, to_status, decided_by, decided_as_role, decision_location_id, decided_at)
  VALUES
    (NEW.id, _action, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
     _actor, _role, _loc, now());
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.log_time_off_request_decision() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_zzz_log_time_off_request_decision ON public.availability_requests;
CREATE TRIGGER trg_zzz_log_time_off_request_decision
  AFTER INSERT OR UPDATE ON public.availability_requests
  FOR EACH ROW EXECUTE FUNCTION public.log_time_off_request_decision();

-- Force decided_by / decided_at on any direct insert (clients have no INSERT grant today; belt and braces).
CREATE OR REPLACE FUNCTION public.force_time_off_decision_actor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.decided_by := auth.uid();
  END IF;
  NEW.decided_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.force_time_off_decision_actor() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_force_time_off_decision_actor ON public.time_off_request_decisions;
CREATE TRIGGER trg_force_time_off_decision_actor
  BEFORE INSERT ON public.time_off_request_decisions
  FOR EACH ROW EXECUTE FUNCTION public.force_time_off_decision_actor();

-- ---------------------------------------------------------------------------
-- 4) Audit table read policy. Append-only: no INSERT / UPDATE / DELETE policy for clients.
--    NEEDS ANDY SECURITY REVIEW BEFORE ANY SHIP.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Time-off decisions readable by requester or managers at covered stores" ON public.time_off_request_decisions;
CREATE POLICY "Time-off decisions readable by requester or managers at covered stores"
  ON public.time_off_request_decisions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.availability_requests ar
      WHERE ar.id = time_off_request_decisions.request_id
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
  );
-- Note: the EXISTS on availability_requests is itself filtered by that table's SELECT policy,
-- so the audit row is never visible to someone who cannot see the request.

-- ---------------------------------------------------------------------------
-- 5) PROPOSED policy changes on availability_requests.  *** NEEDS ANDY SECURITY REVIEW BEFORE ANY SHIP ***
--    Adds: managers / admins / scheduling managers (view only) who manage ANY store the requester is
--    currently assigned to can see the request, even if it was submitted from another store.
--    Existing terms are kept unchanged, so nobody who can see a request today loses it.
-- ---------------------------------------------------------------------------

-- 5a) SELECT. Current (0157):
--   has_location_access(auth.uid(), location_id) AND (own OR super_admin OR admin OR manager
--                                                     OR (scheduling_manager AND has_location_access(...)))
DROP POLICY IF EXISTS "Users can view availability requests at their locations" ON public.availability_requests;
CREATE POLICY "Users can view availability requests at their locations"
  ON public.availability_requests
  FOR SELECT
  USING (
    (
      has_location_access(auth.uid(), availability_requests.location_id)
      AND (
        (auth.uid() = user_id)
        OR is_super_admin(auth.uid())
        OR has_role(auth.uid(), 'admin'::app_role)
        OR has_role(auth.uid(), 'manager'::app_role)
        OR (
          has_role(auth.uid(), 'scheduling_manager'::app_role)
          AND has_location_access(auth.uid(), availability_requests.location_id)
        )
      )
    )
    OR (
      -- NEW: requester works at one of my stores (current user_locations)
      (
        is_super_admin(auth.uid())
        OR has_role(auth.uid(), 'admin'::app_role)
        OR has_role(auth.uid(), 'manager'::app_role)
        OR has_role(auth.uid(), 'scheduling_manager'::app_role)
      )
      AND public.time_off_request_at_my_stores(availability_requests.user_id, availability_requests.location_id)
    )
  );

-- 5b) UPDATE. Current ("Admins can update requests at their locations", Dec 2025):
--   has_location_access(auth.uid(), location_id) AND (has_role admin OR has_role manager)
--   Without this change a manager at the other covered store can SEE the request but cannot approve it.
--   Who may approve whom is still decided by the 0155 approval-chain trigger (unchanged).
DROP POLICY IF EXISTS "Admins can update requests at their locations" ON public.availability_requests;
CREATE POLICY "Admins can update requests at their locations"
  ON public.availability_requests
  FOR UPDATE
  USING (
    (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'manager'::app_role))
    AND (
      has_location_access(auth.uid(), availability_requests.location_id)
      OR public.time_off_request_at_my_stores(availability_requests.user_id, availability_requests.location_id)
    )
  )
  WITH CHECK (
    (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'manager'::app_role))
    AND (
      has_location_access(auth.uid(), availability_requests.location_id)
      OR public.time_off_request_at_my_stores(availability_requests.user_id, availability_requests.location_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 5c) Lock location_id (Andy fix 2). Copy of the live enforce_availability_review_chain body
--     (latest definition: drizzle/migrations/0155_time_off_approval_chain.sql, unchanged since)
--     plus ONE new check right after the user_id lock. It runs even when the status does not change.
--     Trigger binding trg_zz_availability_review_chain is unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_availability_review_chain()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'A time-off request cannot be moved to a different person' USING ERRCODE = '42501';
  END IF;

  IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN RAISE EXCEPTION 'A time-off request cannot be moved to a different store' USING ERRCODE = '42501'; END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;                                    -- edits that don't change status are unchanged
  END IF;

  IF NEW.status = 'withdrawn' THEN
    RETURN NEW;                                    -- withdraw keeps its own rules (withdraw_availability_request)
  END IF;

  IF actor IS NULL THEN
    RETURN NEW;                                    -- service role / back-end jobs
  END IF;

  IF NEW.status IN ('approved', 'denied') THEN
    IF NOT public.can_review_availability_request(OLD.user_id, actor) THEN
      RAISE EXCEPTION '%', COALESCE(public.availability_review_hint(OLD.user_id, actor), 'You cannot approve or deny this request')
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Any other status change (e.g. back to pending). The owner may resubmit their own request;
  -- anyone else must be allowed to review it.
  IF actor = OLD.user_id OR public.can_review_availability_request(OLD.user_id, actor) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'You cannot change the status of this request' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_availability_review_chain() FROM PUBLIC, anon, authenticated;

-- Not changed (flag for Andy / Jordan): withdraw_availability_request lets a manager withdraw only when
-- has_location_access(manager, request.location_id). A manager at another covered store cannot withdraw
-- until that function is widened the same way.

-- Old one-argument version from the first draft (never applied live); drop so only the org-checked version exists.
DROP FUNCTION IF EXISTS public.time_off_request_at_my_stores(uuid);

-- Piggyback (Andy): signed-in and anonymous clients cannot TRUNCATE time-off requests.
-- Rollback: GRANT TRUNCATE ON public.availability_requests TO anon, authenticated;
REVOKE TRUNCATE ON public.availability_requests FROM anon, authenticated;

COMMIT;
