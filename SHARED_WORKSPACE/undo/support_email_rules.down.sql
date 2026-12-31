-- Undo for supabase/migrations/20261229063000_support_email_rules.sql
-- Restore the browser's new-ticket email call (revert the PR) BEFORE running this, or
-- new tickets will stop emailing.
SELECT cron.unschedule('support-summary-overnight')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'support-summary-overnight');
DROP TRIGGER IF EXISTS trg_support_ticket_status_email ON public.support_tickets;
DROP TRIGGER IF EXISTS trg_support_ticket_new_email ON public.support_tickets;
DROP FUNCTION IF EXISTS public._support_ticket_status_email();
DROP FUNCTION IF EXISTS public._support_ticket_new_email();
DROP FUNCTION IF EXISTS public._support_email_call(jsonb);
-- notify_maintenance_failure keeps is_system = true and the 44-row backfill stays:
-- both only correct a label (maintenance failures were never tickets from a person).
