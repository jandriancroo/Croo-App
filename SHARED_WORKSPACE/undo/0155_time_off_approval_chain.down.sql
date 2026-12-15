-- Undo 0155_time_off_approval_chain (Ryan, Dec 14 2026). Restores the pre-0155 behavior:
-- any manager/admin at the store can approve/deny any request, including their own, and inserts may carry any status.
-- Apply AFTER the app code that calls availability_review_permissions is reverted (the app treats a missing
-- RPC as "allowed", so order is not critical, but revert code first to be safe). No data change.
DROP TRIGGER IF EXISTS trg_zz_availability_review_chain ON public.availability_requests;
DROP TRIGGER IF EXISTS trg_zz_availability_insert_status ON public.availability_requests;
DROP FUNCTION IF EXISTS public.enforce_availability_review_chain();
DROP FUNCTION IF EXISTS public.enforce_availability_insert_status();
DROP FUNCTION IF EXISTS public.availability_review_permissions(uuid[]);
DROP FUNCTION IF EXISTS public.availability_review_hint(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_review_availability_request(uuid, uuid);
DROP FUNCTION IF EXISTS public.availability_highest_role_rank(uuid);
DROP FUNCTION IF EXISTS public.availability_approval_role_rank(public.app_role);
