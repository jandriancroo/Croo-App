-- Temporary availability blocks: optional per-weekday "can't work" windows.
-- Requested by Jordan on 2026-12-09 (voice call, 9:56 PM PT). Written by Ryan (Grok Bot).
--
-- ADDITIVE ONLY: one new NULLABLE column. No existing row is read, rewritten or backfilled.
--
-- Meaning (mirrors profiles.weekly_availability exactly, same JSON shape and same meaning):
--   weekly_windows = { monday: { available: boolean, blocks: [{ start: "HH:MM", end: "HH:MM" }] }, ... }
--   Inside the block's date range, on each weekday:
--     available: false             -> can't work that whole day
--     available: true, blocks [..] -> can't work during those windows only
--     available: true, no blocks   -> this block does not restrict that weekday
--   NULL (or {}, or an object that restricts nothing) = FULL DAYS, every day in the range.
--   That is what every existing row (e.g. a "Spring Break" block) already is, so no data changes.
--
-- Overlap rule (same person only): two blocks whose date ranges overlap are allowed ONLY when their
--   windows do not intersect on any weekday that occurs inside the shared dates. A full-day block
--   (NULL windows) conflicts with ANY block whose dates it overlaps. Adjacent windows (end = next start) don't intersect.
--
-- Security (unchanged from 0138): the guard trigger stays SECURITY DEFINER with a pinned
--   search_path = public, pg_temp, EXECUTE revoked from PUBLIC, anon and authenticated. The new
--   helpers are plain functions, also pinned and revoked. Table grants, RLS and the policies
--   (can_manage_temporary_availability -> has_location_access scoping) are NOT touched.
-- Idempotent (safe to re-run).

-- 1) Column
ALTER TABLE public.temporary_availability_blocks
  ADD COLUMN IF NOT EXISTS weekly_windows jsonb;

COMMENT ON COLUMN public.temporary_availability_blocks.weekly_windows IS
  'Optional per-weekday can''t-work windows, same shape/meaning as profiles.weekly_availability. NULL = full days for every day in the range.';

-- 2) Helper: validate + normalize a windows value. Returns NULL when it restricts nothing (= full days).
--    Rejects anything malformed (23514) so the table only ever holds a clean shape.
CREATE OR REPLACE FUNCTION public._temporary_availability_normalize_windows(_w jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  _days constant text[] := ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  _key text; _day text; _d jsonb; _b jsonb; _start text; _end text;
  _blocks jsonb; _out jsonb := '{}'::jsonb; _restricted boolean := false;
BEGIN
  IF _w IS NULL OR _w = 'null'::jsonb OR _w = '{}'::jsonb THEN RETURN NULL; END IF;
  IF jsonb_typeof(_w) <> 'object' THEN
    RAISE EXCEPTION 'Temporary availability windows must be an object of weekdays' USING ERRCODE = '23514';
  END IF;
  FOR _key IN SELECT jsonb_object_keys(_w) LOOP
    IF NOT (_key = ANY (_days)) THEN
      RAISE EXCEPTION 'Unknown weekday in temporary availability windows' USING ERRCODE = '23514';
    END IF;
  END LOOP;

  FOREACH _day IN ARRAY _days LOOP
    _d := _w -> _day;
    IF _d IS NULL OR _d = 'null'::jsonb THEN
      _out := _out || jsonb_build_object(_day, jsonb_build_object('available', true, 'blocks', '[]'::jsonb));
      CONTINUE;
    END IF;
    IF jsonb_typeof(_d) <> 'object' OR (_d ? 'available' AND jsonb_typeof(_d -> 'available') <> 'boolean') THEN
      RAISE EXCEPTION 'Temporary availability windows are not valid for %', _day USING ERRCODE = '23514';
    END IF;
    IF COALESCE((_d ->> 'available')::boolean, true) = false THEN
      _restricted := true;
      _out := _out || jsonb_build_object(_day, jsonb_build_object('available', false, 'blocks', '[]'::jsonb));
      CONTINUE;
    END IF;
    IF _d ? 'blocks' AND jsonb_typeof(_d -> 'blocks') NOT IN ('array', 'null') THEN
      RAISE EXCEPTION 'Temporary availability windows are not valid for %', _day USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(_d -> 'blocks') = 'array' AND jsonb_array_length(_d -> 'blocks') > 24 THEN
      RAISE EXCEPTION 'Too many windows on %', _day USING ERRCODE = '23514';
    END IF;
    _blocks := '[]'::jsonb;
    IF jsonb_typeof(_d -> 'blocks') = 'array' THEN
      FOR _b IN SELECT * FROM jsonb_array_elements(_d -> 'blocks') LOOP
        _start := CASE WHEN jsonb_typeof(_b) = 'object' THEN left(_b ->> 'start', 5) END;
        _end   := CASE WHEN jsonb_typeof(_b) = 'object' THEN left(_b ->> 'end', 5) END;
        IF _start IS NULL OR _end IS NULL
           OR _start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR _end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           OR _end <= _start THEN
          RAISE EXCEPTION 'Each window on % needs a start and an end time, end after start', _day USING ERRCODE = '23514';
        END IF;
        _blocks := _blocks || jsonb_build_array(jsonb_build_object('start', _start, 'end', _end));
      END LOOP;
    END IF;
    IF jsonb_array_length(_blocks) > 0 THEN
      _restricted := true;
      SELECT COALESCE(jsonb_agg(e ORDER BY e ->> 'start', e ->> 'end'), '[]'::jsonb) INTO _blocks
        FROM jsonb_array_elements(_blocks) e;
    END IF;
    _out := _out || jsonb_build_object(_day, jsonb_build_object('available', true, 'blocks', _blocks));
  END LOOP;

  IF NOT _restricted THEN RETURN NULL; END IF;
  RETURN _out;
END; $$;
REVOKE EXECUTE ON FUNCTION public._temporary_availability_normalize_windows(jsonb) FROM PUBLIC, anon, authenticated;

-- 3) Helper: the minute ranges a block blocks on one weekday (end exclusive, so back-to-back windows
--    do not intersect). NULL windows = the whole day. Expects normalized windows.
CREATE OR REPLACE FUNCTION public._temporary_availability_day_ranges(_w jsonb, _dow text)
RETURNS int4range[]
LANGUAGE plpgsql IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE _d jsonb; _b jsonb; _out int4range[] := '{}';
BEGIN
  IF _w IS NULL OR _w = 'null'::jsonb OR _w = '{}'::jsonb THEN RETURN ARRAY[int4range(0, 1440)]; END IF;
  _d := _w -> _dow;
  IF _d IS NULL OR jsonb_typeof(_d) <> 'object' THEN RETURN '{}'; END IF;
  IF COALESCE((_d ->> 'available')::boolean, true) = false THEN RETURN ARRAY[int4range(0, 1440)]; END IF;
  IF jsonb_typeof(_d -> 'blocks') = 'array' THEN
    FOR _b IN SELECT * FROM jsonb_array_elements(_d -> 'blocks') LOOP
      _out := _out || int4range(
        split_part(_b ->> 'start', ':', 1)::int * 60 + split_part(_b ->> 'start', ':', 2)::int,
        split_part(_b ->> 'end', ':', 1)::int * 60 + split_part(_b ->> 'end', ':', 2)::int);
    END LOOP;
  END IF;
  RETURN _out;
END; $$;
REVOKE EXECUTE ON FUNCTION public._temporary_availability_day_ranges(jsonb, text) FROM PUBLIC, anon, authenticated;

-- 4) Guard trigger function: same duties as 0138 (trim name, stamp who/when, fixed owner, per-person
--    lock) plus window normalization and the window-aware overlap check.
--    SECURITY DEFINER so the check sees every row for that person regardless of the caller's RLS.
CREATE OR REPLACE FUNCTION public._temporary_availability_blocks_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _clash record;
  _days constant text[] := ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  _dow text; _from date; _to date; _a int4range[]; _b int4range[]; _x int4range; _y int4range;
  _hit boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'A temporary availability block cannot be moved to another person' USING ERRCODE = '42501';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  ELSE
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
    NEW.created_at := now();
  END IF;
  NEW.name := btrim(NEW.name);
  NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
  NEW.updated_at := now();
  NEW.weekly_windows := public._temporary_availability_normalize_windows(NEW.weekly_windows);

  PERFORM pg_advisory_xact_lock(hashtext('temporary_availability_blocks:' || NEW.user_id::text));

  -- Same person's blocks whose date ranges overlap. Dates overlapping is allowed only when the windows
  -- don't intersect on any weekday that occurs inside the shared dates.
  FOR _clash IN
    SELECT b.name, b.start_date, b.end_date, b.weekly_windows
      FROM public.temporary_availability_blocks b
     WHERE b.user_id = NEW.user_id
       AND b.id <> NEW.id
       AND b.start_date <= NEW.end_date
       AND b.end_date >= NEW.start_date
     ORDER BY b.start_date
  LOOP
    _from := GREATEST(NEW.start_date, _clash.start_date);
    _to := LEAST(NEW.end_date, _clash.end_date);
    -- A full-day block (no windows) on either side conflicts with anything its dates overlap.
    _hit := NEW.weekly_windows IS NULL OR _clash.weekly_windows IS NULL;
    IF NOT _hit THEN
    FOR _dow IN
      SELECT DISTINCT _days[extract(isodow FROM (_from + n))::int]
        FROM generate_series(0, LEAST(_to - _from, 6)) n
    LOOP
      _a := public._temporary_availability_day_ranges(NEW.weekly_windows, _dow);
      _b := public._temporary_availability_day_ranges(_clash.weekly_windows, _dow);
      FOREACH _x IN ARRAY _a LOOP
        FOREACH _y IN ARRAY _b LOOP
          IF _x && _y THEN _hit := true; EXIT; END IF;
        END LOOP;
        EXIT WHEN _hit;
      END LOOP;
      EXIT WHEN _hit;
    END LOOP;
    END IF;
    IF _hit THEN
      RAISE EXCEPTION 'Overlaps "%" (% to %)', _clash.name, _clash.start_date, _clash.end_date
        USING ERRCODE = '23P01';
    END IF;
  END LOOP;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public._temporary_availability_blocks_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS temporary_availability_blocks_guard ON public.temporary_availability_blocks;
CREATE TRIGGER temporary_availability_blocks_guard
  BEFORE INSERT OR UPDATE ON public.temporary_availability_blocks
  FOR EACH ROW EXECUTE FUNCTION public._temporary_availability_blocks_guard();
