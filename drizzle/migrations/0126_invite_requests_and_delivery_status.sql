CREATE TABLE public.invite_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  actor_id uuid,
  kind text NOT NULL CHECK (kind IN ('invite','resend','email_change')),
  from_email text,
  to_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.invite_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.invite_requests TO service_role;
ALTER TABLE public.invite_requests ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_invite_requests_user_created ON public.invite_requests (user_id, created_at DESC);

ALTER TABLE public.email_queue DROP CONSTRAINT email_queue_status_check;
ALTER TABLE public.email_queue ADD CONSTRAINT email_queue_status_check
  CHECK (status = ANY (ARRAY['pending','sent','failed','bounced','complained']));

CREATE OR REPLACE FUNCTION public.check_recovery_token(_token_hash text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.one_time_tokens t
    WHERE t.token_type = 'recovery_token'
      AND t.token_hash = _token_hash
      AND t.created_at > now() - interval '24 hours'
  );
$$;
REVOKE ALL ON FUNCTION public.check_recovery_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_recovery_token(text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_invite_delivery_status(_user_ids uuid[])
RETURNS TABLE(user_id uuid, status text, checked_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, q.status, NULLIF(q.metadata->>'delivery_checked_at','')::timestamptz
  FROM public.profiles p
  CROSS JOIN LATERAL (
    SELECT eq.status, eq.metadata
    FROM public.email_queue eq
    WHERE eq.source IN ('invite','resend_invite')
      AND EXISTS (SELECT 1 FROM unnest(eq.to_addresses) a WHERE lower(a) = lower(p.email))
    ORDER BY eq.created_at DESC
    LIMIT 1
  ) q
  WHERE p.id = ANY(_user_ids)
    AND auth.uid() IS NOT NULL
    AND (
      public.is_super_admin(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.user_locations ul
        WHERE ul.user_id = p.id AND public.has_location_access(auth.uid(), ul.location_id)
      )
    );
$$;
REVOKE ALL ON FUNCTION public.get_invite_delivery_status(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invite_delivery_status(uuid[]) TO authenticated, service_role;