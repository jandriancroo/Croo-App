-- Fast undo for 20261227064500_dynamic_checklist_task_timing.sql
-- Restores check_alerts_sql, checklist_nudge_status, and duplicate_checklist_as_draft
-- to pre-migration weekday-only checks, then drops dynamic_item_shows_on and the 3 columns.

DO $undo$
DECLARE
  def text;
BEGIN
  SELECT pg_get_functiondef('public.check_alerts_sql()'::regprocedure) INTO def;
  IF position('dynamic_item_shows_on' in def) > 0 THEN
    def := replace(
      def,
      $a$            ci.days_of_week,
            ci.repeat_mode,
            ci.repeat_start_date,
            ci.repeat_monthly_occurrence,$a$,
      $a$            ci.days_of_week,$a$
    );
    def := replace(
      def,
      $a$OR public.dynamic_item_shows_on(days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, business_date)$a$,
      $a$OR (days_of_week IS NOT NULL AND business_local_day_mon0 = ANY(days_of_week))$a$
    );
    EXECUTE def;
  END IF;

  SELECT pg_get_functiondef('public.checklist_nudge_status(uuid, uuid)'::regprocedure) INTO def;
  IF position('dynamic_item_shows_on' in def) > 0 THEN
    def := replace(
      def,
      $a$public.dynamic_item_shows_on(i.days_of_week, i.repeat_mode, i.repeat_start_date, i.repeat_monthly_occurrence, local_now::date)$a$,
      $a$dow = ANY(i.days_of_week)$a$
    );
    EXECUTE def;
  END IF;

  SELECT pg_get_functiondef('public.duplicate_checklist_as_draft'::regproc) INTO def;
  IF position('repeat_monthly_occurrence' in def) > 0 THEN
    def := replace(
      def,
      $a$    days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, requires_temperature_validation,$a$,
      $a$    days_of_week, requires_temperature_validation,$a$
    );
    EXECUTE def;
  END IF;
END $undo$;

DROP FUNCTION IF EXISTS public.dynamic_item_shows_on(integer[], text, date, smallint, date);

ALTER TABLE public.checklist_items
  DROP CONSTRAINT IF EXISTS checklist_items_repeat_mode_check,
  DROP CONSTRAINT IF EXISTS checklist_items_repeat_monthly_occurrence_check,
  DROP COLUMN IF EXISTS repeat_monthly_occurrence,
  DROP COLUMN IF EXISTS repeat_start_date,
  DROP COLUMN IF EXISTS repeat_mode;
