-- Dynamic Weekly per-task repeat timing (Jordan approved 2026-12-26).
-- Adds repeat_mode ('weekly' | 'biweekly' | 'monthly_weekday'), repeat_start_date,
-- and repeat_monthly_occurrence (1..4 or -1 for last) to public.checklist_items.
-- Default repeat_mode = 'weekly' preserves 100% of existing items and past history.
-- Undo: SHARED_WORKSPACE/undo/dynamic_checklist_task_timing.down.sql

ALTER TABLE public.checklist_items
  ADD COLUMN IF NOT EXISTS repeat_mode text NOT NULL DEFAULT 'weekly',
  ADD COLUMN IF NOT EXISTS repeat_start_date date,
  ADD COLUMN IF NOT EXISTS repeat_monthly_occurrence smallint;

ALTER TABLE public.checklist_items DROP CONSTRAINT IF EXISTS checklist_items_repeat_mode_check;
ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_repeat_mode_check
  CHECK (repeat_mode IN ('weekly', 'biweekly', 'monthly_weekday'));

ALTER TABLE public.checklist_items DROP CONSTRAINT IF EXISTS checklist_items_repeat_monthly_occurrence_check;
ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_repeat_monthly_occurrence_check
  CHECK (repeat_monthly_occurrence IS NULL OR repeat_monthly_occurrence IN (1, 2, 3, 4, -1));

CREATE OR REPLACE FUNCTION public.dynamic_item_shows_on(
  _days_of_week integer[],
  _repeat_mode text,
  _repeat_start_date date,
  _repeat_monthly_occurrence smallint,
  _d date
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  dow int := EXTRACT(ISODOW FROM _d)::int - 1;
  dd int := EXTRACT(DAY FROM _d)::int;
  dim int;
  week_start_d date;
  week_start_anchor date;
  week_diff int;
BEGIN
  IF _days_of_week IS NULL OR NOT (dow = ANY(_days_of_week)) THEN
    RETURN false;
  END IF;

  IF COALESCE(_repeat_mode, 'weekly') = 'weekly' THEN
    RETURN true;
  END IF;

  IF _repeat_mode = 'biweekly' THEN
    IF _repeat_start_date IS NULL THEN
      RETURN true;
    END IF;
    IF _d < _repeat_start_date THEN
      RETURN false;
    END IF;
    week_start_d := _d - (EXTRACT(ISODOW FROM _d)::int - 1);
    week_start_anchor := _repeat_start_date - (EXTRACT(ISODOW FROM _repeat_start_date)::int - 1);
    week_diff := (week_start_d - week_start_anchor) / 7;
    RETURN week_diff >= 0 AND (week_diff % 2) = 0;
  END IF;

  IF _repeat_mode = 'monthly_weekday' THEN
    IF _repeat_monthly_occurrence IS NULL THEN
      RETURN true;
    END IF;
    IF _repeat_monthly_occurrence = -1 THEN
      dim := EXTRACT(DAY FROM (date_trunc('month', _d) + interval '1 month - 1 day'))::int;
      RETURN (dd + 7) > dim;
    END IF;
    RETURN ((dd - 1) / 7) + 1 = _repeat_monthly_occurrence;
  END IF;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.dynamic_item_shows_on(integer[], text, date, smallint, date) TO authenticated, service_role;

DO $mig$
DECLARE
  def text;
  before text;
BEGIN
  -- 1. Patch public.check_alerts_sql() to honor per-task repeat rules on dynamic lists
  SELECT pg_get_functiondef('public.check_alerts_sql()'::regprocedure) INTO def;
  before := def;
  IF position('dynamic_item_shows_on' in def) = 0 THEN
    def := replace(
      def,
      $a$            ci.days_of_week,$a$,
      $a$            ci.days_of_week,
            ci.repeat_mode,
            ci.repeat_start_date,
            ci.repeat_monthly_occurrence,$a$
    );
    def := replace(
      def,
      $a$OR (days_of_week IS NOT NULL AND business_local_day_mon0 = ANY(days_of_week))$a$,
      $a$OR public.dynamic_item_shows_on(days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, business_date)$a$
    );
    IF def = before OR position('dynamic_item_shows_on' in def) = 0 THEN
      RAISE EXCEPTION 'check_alerts_sql dynamic_item_shows_on patch did not apply';
    END IF;
    EXECUTE def;
  END IF;

  -- 2. Patch public.checklist_nudge_status(uuid, uuid) to honor per-task repeat rules on dynamic lists
  SELECT pg_get_functiondef('public.checklist_nudge_status(uuid, uuid)'::regprocedure) INTO def;
  before := def;
  IF position('dynamic_item_shows_on' in def) = 0 THEN
    def := replace(
      def,
      $a$dow = ANY(i.days_of_week)$a$,
      $a$public.dynamic_item_shows_on(i.days_of_week, i.repeat_mode, i.repeat_start_date, i.repeat_monthly_occurrence, local_now::date)$a$
    );
    IF def = before OR position('dynamic_item_shows_on' in def) = 0 THEN
      RAISE EXCEPTION 'checklist_nudge_status dynamic_item_shows_on patch did not apply';
    END IF;
    EXECUTE def;
  END IF;

  -- 3. Patch public.duplicate_checklist_as_draft to carry repeat columns
  SELECT pg_get_functiondef('public.duplicate_checklist_as_draft'::regproc) INTO def;
  before := def;
  IF position('repeat_monthly_occurrence' in def) = 0 THEN
    def := replace(
      def,
      $a$    days_of_week, requires_temperature_validation,$a$,
      $a$    days_of_week, repeat_mode, repeat_start_date, repeat_monthly_occurrence, requires_temperature_validation,$a$
    );
    IF def = before OR position('repeat_monthly_occurrence' in def) = 0 THEN
      RAISE EXCEPTION 'duplicate_checklist_as_draft repeat columns patch did not apply';
    END IF;
    EXECUTE def;
  END IF;
END $mig$;
