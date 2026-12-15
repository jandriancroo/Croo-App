-- 0155_time_off_approval_chain  (Ryan, Dec 14, 2026 — Jordan's time-off approval chain, pt4001u)
-- NOT APPLIED. Branch feat/time-off-approval-chain only. Idempotent.
--
-- Jordan's rule (approve AND deny):
--   super_admin                         -> anyone, own included
--   brand_admin / fbc / org_admin       -> own, and anyone ranked below them
--   admin                               -> managers and below; NOT own, NOT other admins
--   manager (incl. general_manager)     -> below manager; NOT own, NOT other managers
--   below manager                       -> cannot review
-- Allowed iff reviewer is super_admin
--   OR (reviewer = requester AND reviewer rank >= org_admin level)
--   OR (reviewer <> requester AND reviewer rank strictly above requester rank AND reviewer rank >= manager).
-- Rank = each person's HIGHEST role.
--
-- Adds:
--   1. availability_approval_role_rank(app_role)  - ranking, lower = higher role (same order as 0150 app_role_rank)
--   2. availability_highest_role_rank(uuid)       - a person's highest role rank
--   3. can_review_availability_request(requester, reviewer) - THE rule, single source of truth
--   4. availability_review_permissions(uuid[])   - UI reads this (reviewer = auth.uid()), returns can_review + hint
--   5. BEFORE UPDATE trigger: status change to approved/denied (or any status change except -> withdrawn)
--      must pass the rule for auth.uid(); user_id can never change.
--   6. BEFORE INSERT trigger: pending always ok; self-insert as denied ok (the app's auto-deny after cutoff);
--      approved (or denied for someone else) only if the inserter passes the rule for that requester.
-- auth.uid() IS NULL (service role, migrations, cron, SQL editor) passes the review checks on purpose,
-- so back-end jobs and edge functions keep working. The user_id lock applies to everyone.
-- Store access stays exactly as today (RLS policies unchanged). No data change.
-- Undo: SHARED_WORKSPACE/undo/0155_time_off_approval_chain.down.sql

CREATE OR REPLACE FUNCTION public.availability_approval_role_rank(_role public.app_role)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE _role::text
    WHEN 'super_admin' THEN 0
    WHEN 'brand_admin' THEN 1
    WHEN 'fbc' THEN 2
    WHEN 'org_admin' THEN 3
    WHEN 'admin' THEN 4
    WHEN 'manager' THEN 5
    WHEN 'general_manager' THEN 5
    WHEN 'shift_manager' THEN 6
    WHEN 'shift_manager_in_training' THEN 7
    WHEN 'scheduling_manager' THEN 8
    WHEN 'team_member' THEN 9
    ELSE 99
  END
$function$;

-- Highest role = lowest rank number. No role rows -> 99 (treated as below manager).
CREATE OR REPLACE FUNCTION public.availability_highest_role_rank(_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(MIN(public.availability_approval_role_rank(ur.role)), 99)
  FROM public.user_roles ur
  WHERE ur.user_id = _user_id
$function$;

CREATE OR REPLACE FUNCTION public.can_review_availability_request(_requester_id uuid, _reviewer_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  reviewer_rank integer;
  requester_rank integer;
BEGIN
  IF _requester_id IS NULL OR _reviewer_id IS NULL THEN
    RETURN false;
  END IF;
  reviewer_rank := public.availability_highest_role_rank(_reviewer_id);
  requester_rank := public.availability_highest_role_rank(_requester_id);
  IF reviewer_rank = 0 THEN
    RETURN true;                                   -- super_admin: anyone, own included
  END IF;
  IF _reviewer_id = _requester_id THEN
    RETURN reviewer_rank <= 3;                     -- own: brand_admin / fbc / org_admin and above
  END IF;
  RETURN reviewer_rank < requester_rank AND reviewer_rank <= 5;  -- someone strictly below, reviewer manager+
END;
$function$;

-- Short plain hint for the UI when the signed-in user may not review a request.
CREATE OR REPLACE FUNCTION public.availability_review_hint(_requester_id uuid, _reviewer_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  requester_rank integer;
BEGIN
  IF public.can_review_availability_request(_requester_id, _reviewer_id) THEN
    RETURN NULL;
  END IF;
  requester_rank := public.availability_highest_role_rank(_requester_id);
  IF _requester_id = _reviewer_id THEN
    IF requester_rank = 4 THEN RETURN 'Needs approval from an org admin'; END IF;
    IF requester_rank = 5 THEN RETURN 'Needs approval from an admin'; END IF;
    RETURN 'Needs approval from a manager';
  END IF;
  IF requester_rank <= 3 THEN RETURN 'Only a super admin can review this request'; END IF;
  IF requester_rank = 4 THEN RETURN 'Needs approval from an org admin'; END IF;
  RETURN 'Needs approval from an admin';
END;
$function$;

-- UI entry point: one call for a list of requests, reviewer is always the signed-in user.
CREATE OR REPLACE FUNCTION public.availability_review_permissions(_request_ids uuid[])
RETURNS TABLE (request_id uuid, can_review boolean, hint text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT ar.id,
         public.can_review_availability_request(ar.user_id, auth.uid()),
         public.availability_review_hint(ar.user_id, auth.uid())
  FROM public.availability_requests ar
  WHERE ar.id = ANY (_request_ids)
    AND auth.uid() IS NOT NULL
$function$;

REVOKE ALL ON FUNCTION public.availability_approval_role_rank(public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.availability_highest_role_rank(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_review_availability_request(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.availability_review_hint(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.availability_review_permissions(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.availability_review_permissions(uuid[]) TO authenticated, service_role;

-- UPDATE guard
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

-- INSERT guard
CREATE OR REPLACE FUNCTION public.enforce_availability_insert_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF actor IS NULL THEN
    RETURN NEW;                                    -- service role / back-end jobs
  END IF;
  IF NEW.status IS NULL OR NEW.status = 'pending' THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'denied' AND NEW.user_id = actor THEN
    RETURN NEW;                                    -- app auto-deny after the request cutoff
  END IF;
  IF NEW.status IN ('approved', 'denied')
     AND public.can_review_availability_request(NEW.user_id, actor) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'New time-off requests must start as pending' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_availability_review_chain() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_availability_insert_status() FROM PUBLIC, anon, authenticated;

-- "trg_zz_" so these run after the existing BEFORE triggers (check_duplicate_availability_requests,
-- update_availability_requests_updated_at) — name order decides.
DROP TRIGGER IF EXISTS trg_zz_availability_review_chain ON public.availability_requests;
CREATE TRIGGER trg_zz_availability_review_chain
  BEFORE UPDATE ON public.availability_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_availability_review_chain();

DROP TRIGGER IF EXISTS trg_zz_availability_insert_status ON public.availability_requests;
CREATE TRIGGER trg_zz_availability_insert_status
  BEFORE INSERT ON public.availability_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_availability_insert_status();

-- SQL test plan (run in a transaction and ROLLBACK, never on live without BEGIN):
--   manager approves own request                       -> refused
--   manager approves another manager                   -> refused
--   manager approves team member / shift manager       -> ok
--   admin approves own / another admin                 -> refused
--   admin approves manager                             -> ok
--   org_admin approves own / admin                     -> ok
--   org_admin approves another org_admin               -> refused
--   super_admin approves anyone incl. own              -> ok
--   same checks for deny
--   owner withdraws own pending via RPC                -> ok
--   manager withdraws via RPC                          -> ok
--   team member inserts own approved                   -> refused
--   team member inserts own denied (auto-deny)         -> ok
--   employee edits own denied -> pending (resubmit)    -> ok
--   service role (auth.uid null) updates status        -> ok
