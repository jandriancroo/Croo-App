-- System Admin role (Jordan, 12/28).
-- Helpers keep their normal store role; System Admin is an add-on that opens the
-- System Command Center: system health, alerts, support tickets (read-only),
-- Theo usage, Knowledge Base drafts and the Store matrix. Only the super admin
-- can grant or remove it. Access is checked in the database, not just the menu.

-- 1) Who has it
CREATE TABLE IF NOT EXISTS public.system_admins (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.system_admins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "See own system admin row or super admin sees all" ON public.system_admins;
CREATE POLICY "See own system admin row or super admin sees all" ON public.system_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "Super admin grants system admin" ON public.system_admins;
CREATE POLICY "Super admin grants system admin" ON public.system_admins
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "Super admin removes system admin" ON public.system_admins;
CREATE POLICY "Super admin removes system admin" ON public.system_admins
  FOR DELETE TO authenticated
  USING (public.is_super_admin(auth.uid()));

REVOKE ALL ON public.system_admins FROM anon;
GRANT SELECT, INSERT, DELETE ON public.system_admins TO authenticated;
GRANT ALL ON public.system_admins TO service_role;

-- 2) The check. Super admin always counts.
CREATE OR REPLACE FUNCTION public.is_system_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL AND (
    public.is_super_admin(_user_id)
    OR EXISTS (SELECT 1 FROM public.system_admins s WHERE s.user_id = _user_id)
  )
$$;
REVOKE ALL ON FUNCTION public.is_system_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_system_admin(uuid) TO service_role;

-- What the app asks: "am I a system admin?" (only ever about the caller)
CREATE OR REPLACE FUNCTION public.am_system_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ SELECT public.is_system_admin(auth.uid()) $$;
REVOKE ALL ON FUNCTION public.am_system_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.am_system_admin() TO authenticated, service_role;

-- 3) System admins can write Knowledge Base drafts
CREATE OR REPLACE FUNCTION public.is_kb_editor()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_super_admin(auth.uid())
    OR public.is_system_admin(auth.uid())
    OR EXISTS (SELECT 1 FROM public.kb_editors e WHERE e.user_id = auth.uid() AND e.enabled)
  )
$function$;

-- 4) Theo usage: system admins too (was super admin only). Body unchanged.
CREATE OR REPLACE FUNCTION public.get_theo_usage(_start date, _end date)
 RETURNS TABLE(user_id uuid, user_name text, location_id uuid, location_name text, chat_questions bigint, voice_sessions bigint, voice_seconds bigint, voice_questions bigint, tts_chars bigint, unrecorded_talks bigint, ai_calls bigint, prompt_tokens bigint, completion_tokens bigint, ai_by_model jsonb, last_used timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_system_admin(auth.uid()) THEN
    RAISE EXCEPTION 'System admins only';
  END IF;
  RETURN QUERY
  WITH chat AS (
    SELECT m.user_id, m.location_id, count(*) AS n, max(m.created_at) AS last_at
    FROM theo_chat_messages m
    WHERE m.role = 'user' AND (m.created_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN _start AND _end
    GROUP BY 1, 2
  ), voice AS (
    SELECT v.user_id, v.location_id, count(*) AS n, sum(v.seconds) AS secs, sum(v.questions) AS q,
      sum(v.tts_chars) AS chars,
      -- Never finished saving and older than 10 minutes: length unknown, shown as such (not $0).
      count(*) FILTER (WHERE v.ended_at IS NULL AND v.started_at < now() - interval '10 minutes') AS unrec,
      max(v.started_at) AS last_at
    FROM theo_voice_sessions v
    WHERE (v.started_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN _start AND _end
    GROUP BY 1, 2
  ), aim AS (
    SELECT a.user_id, a.location_id, coalesce(a.model, 'unknown') AS model, count(*) AS n,
      sum(a.prompt_tokens) AS pt, sum(a.completion_tokens) AS ct, max(a.created_at) AS last_at
    FROM theo_ai_usage a
    WHERE (a.created_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN _start AND _end
    GROUP BY 1, 2, 3
  ), ai AS (
    SELECT aim.user_id, aim.location_id, sum(aim.n) AS n, sum(aim.pt) AS pt, sum(aim.ct) AS ct,
      jsonb_object_agg(aim.model, jsonb_build_object('pt', aim.pt, 'ct', aim.ct)) AS by_model,
      max(aim.last_at) AS last_at
    FROM aim GROUP BY 1, 2
  ), k AS (
    SELECT c.user_id, c.location_id FROM chat c
    UNION SELECT v.user_id, v.location_id FROM voice v
    UNION SELECT a.user_id, a.location_id FROM ai a
  )
  SELECT k.user_id,
    CASE WHEN k.user_id IS NULL THEN 'Theo (automatic updates)' ELSE coalesce(nullif(trim(p.full_name), ''), 'Unknown') END,
    k.location_id, l.name,
    coalesce(c.n, 0), coalesce(v.n, 0), coalesce(v.secs, 0)::bigint, coalesce(v.q, 0)::bigint,
    coalesce(v.chars, 0)::bigint, coalesce(v.unrec, 0)::bigint,
    coalesce(a.n, 0)::bigint, coalesce(a.pt, 0)::bigint, coalesce(a.ct, 0)::bigint, coalesce(a.by_model, '{}'::jsonb),
    greatest(c.last_at, v.last_at, a.last_at)
  FROM k
  LEFT JOIN chat c ON c.user_id IS NOT DISTINCT FROM k.user_id AND c.location_id IS NOT DISTINCT FROM k.location_id
  LEFT JOIN voice v ON v.user_id IS NOT DISTINCT FROM k.user_id AND v.location_id IS NOT DISTINCT FROM k.location_id
  LEFT JOIN ai a ON a.user_id IS NOT DISTINCT FROM k.user_id AND a.location_id IS NOT DISTINCT FROM k.location_id
  LEFT JOIN profiles p ON p.id = k.user_id
  LEFT JOIN locations l ON l.id = k.location_id;
END $function$;

-- 5) The panel's numbers, in one read. Nothing here changes data.
CREATE OR REPLACE FUNCTION public.get_system_overview(_hours integer DEFAULT 24)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  h integer := least(greatest(coalesce(_hours, 24), 1), 48);
  since timestamptz := now() - make_interval(hours => least(greatest(coalesce(_hours, 24), 1), 48));
  bucket interval := make_interval(mins => greatest(1, least(greatest(coalesce(_hours, 24), 1), 48) * 60 / 48));
  out jsonb := '{}'::jsonb;
  v jsonb;
BEGIN
  IF NOT public.is_system_admin(auth.uid()) THEN
    RAISE EXCEPTION 'System admins only';
  END IF;

  -- Right now
  SELECT jsonb_build_object(
    'connections', (SELECT count(*) FROM pg_stat_activity),
    'busy', (SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND backend_type = 'client backend'),
    'max_connections', current_setting('max_connections')::int,
    'last_tick', (SELECT max(minute_start) FROM db_stall_minutes),
    'db_up_since', pg_postmaster_start_time()
  ) INTO v;
  out := out || jsonb_build_object('now', v, 'hours', h);

  -- Pressure lines (about 48 points)
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'t'), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object(
      't', date_bin(bucket, s.minute_start, timestamptz '2026-01-01'),
      'connections', max(s.max_connections),
      'busy', max(s.max_active),
      'lock_waiters', max(s.max_lock_waiters),
      'idle_in_tx', max(s.max_idle_in_tx),
      'slowest_s', max(s.max_stmt_secs)
    ) AS x
    FROM db_stall_minutes s WHERE s.minute_start >= since
    GROUP BY date_bin(bucket, s.minute_start, timestamptz '2026-01-01')
  ) q;
  out := out || jsonb_build_object('series', v);

  -- Freeze gaps: minutes with no recorder rows (the database went silent)
  SELECT coalesce(jsonb_agg(jsonb_build_object('at', g.prev_at, 'seconds', g.gap_s) ORDER BY g.prev_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT lag(minute_start) OVER (ORDER BY minute_start) AS prev_at,
           extract(epoch FROM minute_start - lag(minute_start) OVER (ORDER BY minute_start))::int - 60 AS gap_s
    FROM db_stall_minutes WHERE minute_start >= since - interval '1 minute'
  ) g WHERE g.gap_s >= 60;
  out := out || jsonb_build_object('freeze_gaps', v);

  -- Failed scheduled jobs
  BEGIN
    SELECT jsonb_build_object(
      'count', count(*),
      'recent', coalesce((SELECT jsonb_agg(r ORDER BY r->>'at' DESC) FROM (
        SELECT jsonb_build_object('at', d.start_time, 'job', j.jobname, 'message', left(coalesce(d.return_message, ''), 160)) AS r
        FROM cron.job_run_details d LEFT JOIN cron.job j ON j.jobid = d.jobid
        WHERE d.status = 'failed' AND d.start_time >= since
        ORDER BY d.start_time DESC LIMIT 8) z), '[]'::jsonb)
    ) INTO v
    FROM cron.job_run_details d WHERE d.status = 'failed' AND d.start_time >= since;
  EXCEPTION WHEN OTHERS THEN v := jsonb_build_object('count', null, 'recent', '[]'::jsonb);
  END;
  out := out || jsonb_build_object('failed_jobs', v);

  -- Query watch
  BEGIN
    SELECT coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'avg_ms', round(q.avg_ms::numeric, 1), 'calls', q.calls)), '[]'::jsonb) INTO v FROM (
      SELECT 'Checklist progress lookup' AS name,
             sum(total_exec_time) / nullif(sum(calls), 0) AS avg_ms, sum(calls) AS calls
      FROM extensions.pg_stat_statements WHERE query ILIKE '%get_checklist_answered_items%'
    ) q WHERE q.calls > 0;
  EXCEPTION WHEN OTHERS THEN v := '[]'::jsonb;
  END;
  out := out || jsonb_build_object('queries', v);

  -- Support tickets still open, newest first, with what happened last
  SELECT coalesce(jsonb_agg(t ORDER BY t->>'created_at' DESC), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object(
      'id', st.id, 'ticket_number', st.ticket_number, 'category', st.category, 'status', st.status,
      'is_system', st.is_system, 'description', left(st.description, 200), 'created_at', st.created_at,
      'last_message', lm.content, 'last_message_at', lm.created_at,
      'last_from_staff', CASE WHEN lm.sender_id IS NULL THEN NULL ELSE public.is_system_admin(lm.sender_id) END
    ) AS t
    FROM support_tickets st
    LEFT JOIN LATERAL (
      SELECT m.content, m.created_at, m.sender_id FROM support_messages m
      WHERE m.ticket_id = st.id ORDER BY m.created_at DESC LIMIT 1
    ) lm ON true
    WHERE st.status <> 'resolved'
    ORDER BY st.created_at DESC LIMIT 25
  ) x;
  out := out || jsonb_build_object('tickets', v,
    'tickets_open', (SELECT count(*) FROM support_tickets WHERE status <> 'resolved'),
    'tickets_open_people', (SELECT count(*) FROM support_tickets WHERE status <> 'resolved' AND NOT is_system));

  -- Panel alerts sent to users (latest 6)
  SELECT coalesce(jsonb_agg(a ORDER BY a->>'at' DESC NULLS LAST), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object('title', sa.title, 'status', sa.status, 'at', coalesce(sa.published_at, sa.scheduled_for, sa.created_at)) AS a
    FROM system_alerts sa ORDER BY coalesce(sa.published_at, sa.scheduled_for, sa.created_at) DESC NULLS LAST LIMIT 6
  ) y;
  out := out || jsonb_build_object('panel_alerts', v);

  -- Knowledge Base
  out := out || jsonb_build_object('kb', jsonb_build_object(
    'drafts', (SELECT count(*) FROM kb_articles WHERE status = 'draft'),
    'published', (SELECT count(*) FROM kb_articles WHERE status = 'published')));

  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.get_system_overview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_system_overview(integer) TO authenticated, service_role;

-- 6) Store matrix: every store with brand, org, active state and its integrations
CREATE OR REPLACE FUNCTION public.get_store_matrix()
RETURNS TABLE(location_id uuid, location_name text, brand_name text, org_name text, is_active boolean,
              is_test boolean, fresh_kds_active boolean, integrations jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.is_system_admin(auth.uid()) THEN
    RAISE EXCEPTION 'System admins only';
  END IF;
  RETURN QUERY
  SELECT l.id, l.name, coalesce(b.name, 'No brand'), coalesce(o.name, 'No org'),
         coalesce(l.is_active, false), coalesce(l.is_test_location, false), coalesce(l.fresh_kds_active, false),
         coalesce((SELECT jsonb_object_agg(li.integration_type::text, coalesce(li.is_active, false))
                   FROM location_integrations li WHERE li.location_id = l.id), '{}'::jsonb)
  FROM locations l
  LEFT JOIN organizations o ON o.id = l.organization_id
  LEFT JOIN brands b ON b.id = coalesce(l.brand_id, o.brand_id)
  ORDER BY 3, 4, 2;
END $$;
REVOKE ALL ON FUNCTION public.get_store_matrix() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_matrix() TO authenticated, service_role;

-- 7) Super admin's list of system admins (names + emails)
CREATE OR REPLACE FUNCTION public.list_system_admins()
RETURNS TABLE(user_id uuid, full_name text, email text, granted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Super admin only';
  END IF;
  RETURN QUERY
  SELECT s.user_id, p.full_name, p.email, s.granted_at
  FROM system_admins s LEFT JOIN profiles p ON p.id = s.user_id
  ORDER BY s.granted_at;
END $$;
REVOKE ALL ON FUNCTION public.list_system_admins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_system_admins() TO authenticated, service_role;
