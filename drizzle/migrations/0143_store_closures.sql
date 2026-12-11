-- Store Closures (RC-110). Approved by Jordan 2026-12-11 (scope [t3759u], holiday list [t3765u]).
-- Written by Ryan (Grok Bot) directly in git. NOT APPLIED until Jordan says go.
--
-- ADDITIVE ONLY. What this adds:
--   * public.location_closures           one-off full-day closures per store (starts empty)
--   * public.location_holiday_closures   repeating-holiday toggles per store (row present = ticked; starts empty = all unticked)
--   * public._store_holiday_date(key, year)        the date a repeating holiday falls on in a year (Easter = Gregorian computus)
--   * public._store_closure_label(location, date)  'Thanksgiving Day' / the one-off note / 'Store Closed', or NULL when open
--   * public._is_store_closed(location, date)      boolean; the ONE server-side answer the Salary build will call
--   * RLS: anyone with access to the store reads; manager-and-above at that store adds/removes.
--
-- What it does NOT change: no existing table, column, policy, function or trigger is altered.
-- location_settings.blackout_dates (no time off allowed) is untouched and separate: blackout = no time off,
-- closure = store closed. Nothing here reads or writes time_punches, payroll_hours, labor_shifts,
-- exports or any pay math. Nothing calls these functions yet.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0143_store_closures.down.sql

CREATE TABLE IF NOT EXISTS public.location_closures (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id  uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  closure_date date NOT NULL,
  label        text CHECK (label IS NULL OR char_length(label) <= 60),
  created_by   uuid DEFAULT auth.uid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT location_closures_location_date_key UNIQUE (location_id, closure_date)
);

CREATE TABLE IF NOT EXISTS public.location_holiday_closures (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id  uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  holiday_key  text NOT NULL CONSTRAINT location_holiday_closures_key_check CHECK (holiday_key IN (
                 'new_years_day','easter_sunday','memorial_day','independence_day',
                 'labor_day','thanksgiving','christmas_eve','christmas_day')),
  created_by   uuid DEFAULT auth.uid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT location_holiday_closures_location_key_key UNIQUE (location_id, holiday_key)
);

-- Access: read = anyone who can see the store (schedule grays the day for everyone);
-- write = manager and above at that store. No anon access.
ALTER TABLE public.location_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_holiday_closures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.location_closures, public.location_holiday_closures FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.location_closures, public.location_holiday_closures TO authenticated, service_role;

DROP POLICY IF EXISTS "Store members read closures" ON public.location_closures;
CREATE POLICY "Store members read closures" ON public.location_closures
  FOR SELECT TO authenticated
  USING (public.has_location_access(auth.uid(), location_id));
DROP POLICY IF EXISTS "Managers add closures" ON public.location_closures;
CREATE POLICY "Managers add closures" ON public.location_closures
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));
DROP POLICY IF EXISTS "Managers edit closures" ON public.location_closures;
CREATE POLICY "Managers edit closures" ON public.location_closures
  FOR UPDATE TO authenticated
  USING (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id))
  WITH CHECK (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));
DROP POLICY IF EXISTS "Managers remove closures" ON public.location_closures;
CREATE POLICY "Managers remove closures" ON public.location_closures
  FOR DELETE TO authenticated
  USING (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));

DROP POLICY IF EXISTS "Store members read holiday closures" ON public.location_holiday_closures;
CREATE POLICY "Store members read holiday closures" ON public.location_holiday_closures
  FOR SELECT TO authenticated
  USING (public.has_location_access(auth.uid(), location_id));
DROP POLICY IF EXISTS "Managers add holiday closures" ON public.location_holiday_closures;
CREATE POLICY "Managers add holiday closures" ON public.location_holiday_closures
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));
DROP POLICY IF EXISTS "Managers remove holiday closures" ON public.location_holiday_closures;
CREATE POLICY "Managers remove holiday closures" ON public.location_holiday_closures
  FOR DELETE TO authenticated
  USING (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));

-- The date a repeating holiday falls on in a given year. Kept identical to src/lib/storeClosures.ts holidayDate().
CREATE OR REPLACE FUNCTION public._store_holiday_date(_holiday_key text, _year integer)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; dt date;
BEGIN
  IF _year IS NULL THEN RETURN NULL; END IF;
  CASE _holiday_key
    WHEN 'new_years_day'    THEN RETURN make_date(_year, 1, 1);
    WHEN 'independence_day' THEN RETURN make_date(_year, 7, 4);
    WHEN 'christmas_eve'    THEN RETURN make_date(_year, 12, 24);
    WHEN 'christmas_day'    THEN RETURN make_date(_year, 12, 25);
    WHEN 'memorial_day' THEN   -- last Monday of May
      dt := make_date(_year, 5, 31);
      RETURN dt - ((extract(isodow FROM dt)::int - 1));
    WHEN 'labor_day' THEN      -- first Monday of September
      dt := make_date(_year, 9, 1);
      RETURN dt + ((8 - extract(isodow FROM dt)::int) % 7);
    WHEN 'thanksgiving' THEN   -- fourth Thursday of November
      dt := make_date(_year, 11, 1);
      RETURN dt + ((11 - extract(isodow FROM dt)::int) % 7) + 21;
    WHEN 'easter_sunday' THEN  -- Gregorian (Meeus/Jones/Butcher)
      a := _year % 19; b := _year / 100; c := _year % 100; d := b / 4; e := b % 4;
      f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
      i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
      RETURN make_date(_year, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
    ELSE RETURN NULL;
  END CASE;
END $$;

-- Why a store is closed on a date, or NULL when it is open. A one-off closure wins over a holiday
-- (its note, else 'Store Closed'). SECURITY INVOKER: callers see only stores RLS lets them see;
-- the server (service_role) sees all.
CREATE OR REPLACE FUNCTION public._store_closure_label(_location_id uuid, _date date)
RETURNS text LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT COALESCE(
    (SELECT COALESCE(NULLIF(btrim(c.label), ''), 'Store Closed')
       FROM public.location_closures c
      WHERE c.location_id = _location_id AND c.closure_date = _date
      LIMIT 1),
    (SELECT CASE h.holiday_key
              WHEN 'new_years_day' THEN 'New Year''s Day'
              WHEN 'easter_sunday' THEN 'Easter Sunday'
              WHEN 'memorial_day' THEN 'Memorial Day'
              WHEN 'independence_day' THEN 'Independence Day'
              WHEN 'labor_day' THEN 'Labor Day'
              WHEN 'thanksgiving' THEN 'Thanksgiving Day'
              WHEN 'christmas_eve' THEN 'Christmas Eve'
              WHEN 'christmas_day' THEN 'Christmas Day'
            END
       FROM public.location_holiday_closures h
      WHERE h.location_id = _location_id
        AND public._store_holiday_date(h.holiday_key, extract(year FROM _date)::int) = _date
      ORDER BY h.holiday_key
      LIMIT 1)
  )
$$;

CREATE OR REPLACE FUNCTION public._is_store_closed(_location_id uuid, _date date)
RETURNS boolean LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT _location_id IS NOT NULL AND _date IS NOT NULL
     AND public._store_closure_label(_location_id, _date) IS NOT NULL
$$;

REVOKE ALL ON FUNCTION public._store_holiday_date(text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._store_closure_label(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._is_store_closed(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._store_holiday_date(text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._store_closure_label(uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._is_store_closed(uuid, date) TO authenticated, service_role;
