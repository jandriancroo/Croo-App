-- Support email rules (Jordan, 12/28/2026 ~9:57 PM PT):
--   * a new ticket filed by a person emails the support group right away
--   * a status change on a person's ticket emails the support group
--   * follow-up messages and automatic system alerts never email on their own
--   * an overnight summary (midnight Pacific) covers new / completed / open tickets plus
--     system alerts grouped by store
-- Emails are built and queued only by support-email-service (one sender, same look).
-- These triggers call it from the database, so an email no longer depends on the
-- filer's app staying open. The browser's own new-ticket call is removed in the same PR.
--
-- Also: nightly maintenance failure tickets were created with is_system = false, so
-- they looked like tickets from a person (44 rows on 12/28). They are now marked
-- is_system = true going forward and backfilled.
-- Undo: SHARED_WORKSPACE/undo/support_email_rules.down.sql

-- 1) Maintenance failure tickets are system tickets.
CREATE OR REPLACE FUNCTION public.notify_maintenance_failure()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  super_admin_id uuid;
  location_name text;
BEGIN
  -- Only act when transitioning into a permanently-failed state
  IF NEW.status <> 'error' OR NEW.retry_count < 3 THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'error' THEN
    RETURN NEW; -- already handled
  END IF;

  -- PFG already gets its own ticket from the edge function — skip to avoid dupes
  IF NEW.task_type = 'refresh_pfg_token' THEN
    RETURN NEW;
  END IF;

  SELECT user_id INTO super_admin_id
  FROM public.user_roles
  WHERE role = 'super_admin'
  LIMIT 1;

  IF super_admin_id IS NULL THEN
    RAISE WARNING 'notify_maintenance_failure: no super_admin found, skipping ticket';
    RETURN NEW;
  END IF;

  SELECT name INTO location_name
  FROM public.locations
  WHERE id = NEW.location_id;

  INSERT INTO public.support_tickets (
    user_id,
    category,
    description,
    occurrence_time,
    is_system
  ) VALUES (
    super_admin_id,
    'data_sync_issues',
    format(
      '%s — System Alert: nightly maintenance task "%s" failed after %s retries for target date %s.%sError: %s',
      COALESCE(location_name, 'Unknown location'),
      NEW.task_type,
      NEW.retry_count,
      COALESCE(NEW.target_date::text, 'n/a'),
      E'\n\n',
      COALESCE(NEW.error_message, 'no error message captured')
    ),
    now(),
    true
  );

  RETURN NEW;
END;
$function$;

UPDATE public.support_tickets
SET is_system = true
WHERE is_system = false
  AND description LIKE '% — System Alert: %';

-- 2) One helper that asks support-email-service to send, from the database.
CREATE OR REPLACE FUNCTION public._support_email_call(_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM net.http_post(
    url := 'https://lmodeiyrpwvgyqcvjkjr.supabase.co/functions/v1/support-email-service',
    headers := public.cron_edge_headers(),
    body := _payload
  );
EXCEPTION WHEN OTHERS THEN
  -- Never block a ticket save because the email call failed.
  RAISE WARNING 'support email call failed: %', SQLERRM;
END;
$function$;
REVOKE ALL ON FUNCTION public._support_email_call(jsonb) FROM PUBLIC, anon, authenticated;

-- 3) New ticket from a person.
CREATE OR REPLACE FUNCTION public._support_ticket_new_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._support_email_call(jsonb_build_object(
    'action', 'support_ticket',
    'payload', jsonb_build_object('ticket_id', NEW.id, 'event_type', 'new_ticket')
  ));
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public._support_ticket_new_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_support_ticket_new_email ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_new_email
  AFTER INSERT ON public.support_tickets
  FOR EACH ROW WHEN (NOT NEW.is_system)
  EXECUTE FUNCTION public._support_ticket_new_email();

-- 4) Status change on a person's ticket (one email per change).
CREATE OR REPLACE FUNCTION public._support_ticket_status_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._support_email_call(jsonb_build_object(
    'action', 'support_ticket',
    'payload', jsonb_build_object(
      'ticket_id', NEW.id,
      'event_type', 'status_changed',
      'old_status', OLD.status::text,
      'new_status', NEW.status::text,
      'change_key', NEW.status::text || '_' || floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint::text
    )
  ));
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public._support_ticket_status_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_support_ticket_status_email ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_status_email
  AFTER UPDATE OF status ON public.support_tickets
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NOT NEW.is_system)
  EXECUTE FUNCTION public._support_ticket_status_email();

-- 5) Overnight summary: 08:00 UTC = midnight PST (1 AM during daylight time). Covers the last 24 hours.
SELECT cron.unschedule('support-summary-overnight')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'support-summary-overnight');
SELECT cron.schedule(
  'support-summary-overnight',
  '0 8 * * *',
  $$ SELECT public._support_email_call('{"action":"send_support_summary","payload":{}}'::jsonb); $$
);
