-- Salary Update (RC-123) + v2 (store splits, forward-only raises, wage visibility ladder).
-- v1 approved by Jordan 2026-12-11 ([t3844u] "yes today forward"); v2 plan from Jordan 2026-12-12.
-- Written by Ryan (Grok Bot) directly in git. NOT APPLIED until Jordan says go (with the 60-day zero-diff check).
-- 0144 was never applied anywhere, so v2 is folded into this one file (one clean unapplied migration + one undo).
--
-- ADDITIVE. What this adds:
--   * public.employee_salary            dated weekly-salary periods (starts EMPTY). One period per person per day.
--                                       A raise or a split change = a NEW period from its start date; the old period
--                                       ends the day before, so earlier days keep the old amount forever (no catch-up).
--                                       location_id = the home store whose clock decides "today" (always in the split).
--   * public.employee_salary_split      each period's stores and shares (percentage numeric(5,2), > 0, <= 100),
--                                       total exactly 100.00 per period (checked at commit). Locked once the period starts.
--   * trg_employee_salary_guard         start date today-or-later (store business day) so past labor never shifts;
--                                       no overlapping periods per person; started periods can only be ended, not edited.
--   * trg_zz_employee_salary_active     on profiles.is_active: deactivate -> effective_to = today (days already posted
--                                       stay); reactivate -> same salary + split again from the reactivation day.
--   * public._salary_store_open / _salary_week_open_days / _salary_people_for_date / _salary_labor_for_date
--       THE one salary math: weekly_salary x store share / open days in that store's labor workweek
--       (labor_rules.workweek_start_dow, default Monday). Closed = location_hours.is_closed for that weekday OR
--       _is_store_closed (0143 one-offs + holidays). Closed day = $0. Posts every open day in the period, punches or not.
--   * public._salary_covers_user / _salary_hourly_offset / _salary_labor_adjustment
--       no double count: while someone has a salary period covering a date, their own punches / shifts add $0 hourly cost.
--   * Wage visibility ladder (Jordan 2026-12-12): public._can_view_employee_wage(viewer, target, store) is THE answer to
--       "may this person see that person's pay?" -- team_member / shift_manager: own only; manager: + shift managers and
--       team members; admin: + managers (not other admins); org_admin: everyone at their stores (incl. other org admins).
--       Their stores only. super_admin (Jordan 2026-12-12) sits at the TOP, level with org_admin (rank 5, viewer AND target
--       side), and sees / manages every wage and salary everywhere, with or without user_locations rows (is_super_admin).
--       Roles not on the ladder (general_manager, brand_admin, fbc, scheduling_manager, shift_manager_in_training)
--       see their own pay only until Jordan places them (one line: _wage_ladder_rank).
--       Wired into get_current_wage, get_current_wages_batch, the wage_history read policy, employee_salary(+split)
--       read policies, get_salary_labor and salary save/end.
--   * Option A (Jordan 2026-12-12 [pt3863u]): public._wage_for_labor(user, date) = THE real wage for labor/pay math
--       (wage_history latest on/before date -> profiles.hourly_wage -> 15.00). service_role only (no app user can call it).
--       get_current_wage no longer peeks at PG_CONTEXT: ladder check -> _wage_for_labor, else 15.00 / blended as before.
--   * Schedule ladder RPCs: get_visible_wages_batch (per person: can_view + wage, NULL when hidden) and
--       get_schedule_hidden_labor (per DAY hidden people's real hours + $, never per person) so Day / Week totals
--       stay the real cost for every viewer while per-person $ follow the ladder.
--   * payroll_hours (live body read 2026-12-12, only "0144" lines added): pay math calls _wage_for_labor (same numbers
--       as today: zero-diff tested); the returned wage column is NULL for people the ladder hides from the caller,
--       unless the caller is super_admin / org admin (they see every wage). Hours / OT / DT / wage_missing unchanged.
--   * RPCs: save_employee_salary(user, weekly, from, splits), end_employee_salary, get_salary_labor.
--   * Server labor wired (bodies = live definitions read 2026-12-11, re-checked 2026-12-12, only "0144" lines added):
--       _store_labor (dashboard / reports / get_store_labor / get_live_labor_totals / get_labor_totals_for_dates / pulses),
--       _labor_pace_core + _labor_scheduled_labor + fill_labor_pace_scorecard (labor pace + scorecard),
--       _schedule_week_labor_check (approval check, kept equal to the schedule Labor row).
--     Every added labor term is exactly 0 when employee_salary has no row for that date -> zero labor diff today.
--
-- What it does NOT change: the punch clock, time_punches, _labor_pair_shifts, labor_day_totals, labor_day_user_totals,
-- labor_shifts, labor_cache rows, wage_history rows, PTO, labor_week_pay, payroll_hours hours / OT / DT / PTO math.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0144_employee_salary.down.sql

-- 0) Refuse to run if a function / policy we replace changed on live since this file was written (or 0143 is missing).
DO $guard$
DECLARE r record; v_src text;
BEGIN
  IF to_regprocedure('public._is_store_closed(uuid,date)') IS NULL THEN
    RAISE EXCEPTION '0144 needs 0143 (Store Closures) applied first';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('_store_labor(uuid,date,boolean)',                '95a5420c9da8b17f7cdff3b95e0a60c2'),
      ('_labor_pace_core(uuid,date,boolean,boolean)',    '5a8cc760d1c230e50fcfa0024e40429e'),
      ('_labor_scheduled_labor(uuid,date)',              'fe7697ebb392e2104cb5acd3fd1ed5c9'),
      ('fill_labor_pace_scorecard()',                    '7a6cc3c8a44b1f46f42455b807ff767d'),
      ('_schedule_week_labor_check(uuid)',               '54a39b84a72ca08e6e38de999902f3b5'),
      ('get_current_wage(uuid,date,uuid)',               'bba484129c98309af6d623bb4cc5aeb6'),
      ('get_current_wages_batch(uuid[],date,uuid)',      'e97963ade4029b83af2bc2944ed3c44e'),
      ('payroll_hours(uuid,date,date)',                  'e69aac3b62309cebcfb57a1fd740769a')) v(sig, pre_md5)
  LOOP
    SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = to_regprocedure('public.' || r.sig);
    IF v_src IS NULL THEN RAISE EXCEPTION '0144: public.% is missing', r.sig; END IF;
    IF md5(v_src) <> r.pre_md5 AND position('0144' IN v_src) = 0 THEN
      RAISE EXCEPTION '0144: live public.% changed since this migration was written (2026-12-12); re-read it before applying', r.sig;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'wage_history' AND cmd = 'SELECT'
                    AND policyname IN ('Admins can view all wage history', 'Wage history follows the wage ladder')) THEN
    RAISE EXCEPTION '0144: the wage_history read policy changed since this migration was written; re-read it before applying';
  END IF;
END $guard$;

-- 1) Tables
CREATE TABLE IF NOT EXISTS public.employee_salary (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  location_id           uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,  -- home store (its clock = "today"); always in the split
  weekly_salary         numeric(12,2) NOT NULL CONSTRAINT employee_salary_weekly_check CHECK (weekly_salary > 0 AND weekly_salary <= 100000),
  effective_from        date NOT NULL,
  effective_to          date,            -- last salaried day, inclusive; NULL = open
  ended_by_deactivation boolean NOT NULL DEFAULT false,
  created_by            uuid DEFAULT auth.uid(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  -- effective_to = effective_from - 1 is an empty row (a future start that was called off by a deactivation)
  CONSTRAINT employee_salary_dates_check CHECK (effective_to IS NULL OR effective_to >= effective_from - 1)
);
CREATE INDEX IF NOT EXISTS employee_salary_user_from_idx ON public.employee_salary (user_id, effective_from);
CREATE INDEX IF NOT EXISTS employee_salary_location_from_idx ON public.employee_salary (location_id, effective_from);

-- Each period's stores. numeric(5,2): 33.3 / 33.3 / 33.4 (and 33.33 / 33.33 / 33.34) total exactly 100.00.
CREATE TABLE IF NOT EXISTS public.employee_salary_split (
  salary_id   uuid NOT NULL REFERENCES public.employee_salary(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  percentage  numeric(5,2) NOT NULL CONSTRAINT employee_salary_split_pct_check CHECK (percentage > 0 AND percentage <= 100),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salary_id, location_id)
);
CREATE INDEX IF NOT EXISTS employee_salary_split_location_idx ON public.employee_salary_split (location_id);

-- 2) Wage visibility ladder. THE one server answer to "may this person see that person's pay (hourly or salary)?"
-- Ladder rank of one role. Roles Jordan has not placed yet return NULL = own pay only (fail closed).
CREATE OR REPLACE FUNCTION public._wage_ladder_rank(_role text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE _role
    WHEN 'team_member'   THEN 1
    WHEN 'shift_manager' THEN 2
    WHEN 'manager'       THEN 3
    WHEN 'admin'         THEN 4
    WHEN 'org_admin'     THEN 5
    WHEN 'super_admin'   THEN 5  -- top of the ladder, level with org_admin (Jordan 2026-12-12)
    ELSE NULL  -- general_manager, brand_admin, fbc, scheduling_manager, shift_manager_in_training: not placed
  END
$$;

-- A person's ladder rank = their highest placed role (NULL when they hold no placed role).
CREATE OR REPLACE FUNCTION public._wage_ladder_rank_of(_user_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT max(public._wage_ladder_rank(ur.role::text)) FROM public.user_roles ur WHERE ur.user_id = _user_id
$$;

-- _location_id given: viewer must have access to that store AND the person must be assigned to it.
-- _location_id NULL: the person must be assigned to at least one store the viewer has access to.
-- Target side fails closed too: someone holding a role not on the ladder (or no role) is visible only to themselves
-- and to org admins at their stores (and super admins, everywhere).
CREATE OR REPLACE FUNCTION public._can_view_employee_wage(_viewer_id uuid, _target_user_id uuid, _location_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_rank int; t_rank int; t_unplaced boolean;
BEGIN
  IF _viewer_id IS NULL OR _target_user_id IS NULL THEN RETURN false; END IF;
  IF _viewer_id = _target_user_id THEN RETURN true; END IF;
  v_rank := public._wage_ladder_rank_of(_viewer_id);
  IF coalesce(v_rank, 0) < 3 THEN RETURN false; END IF;
  IF v_rank >= 5 AND public.is_super_admin(_viewer_id) THEN RETURN true; END IF;  -- super admin: every person, every store
  IF _location_id IS NOT NULL THEN
    IF NOT public.has_location_access(_viewer_id, _location_id)
       OR NOT EXISTS (SELECT 1 FROM public.user_locations ul
                       WHERE ul.user_id = _target_user_id AND ul.location_id = _location_id) THEN
      RETURN false;
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.user_locations ul
                     WHERE ul.user_id = _target_user_id AND public.has_location_access(_viewer_id, ul.location_id)) THEN
    RETURN false;
  END IF;
  IF v_rank >= 5 THEN RETURN true; END IF;
  SELECT max(public._wage_ladder_rank(ur.role::text)), bool_or(public._wage_ladder_rank(ur.role::text) IS NULL)
    INTO t_rank, t_unplaced
    FROM public.user_roles ur WHERE ur.user_id = _target_user_id;
  IF t_rank IS NULL OR coalesce(t_unplaced, true) THEN RETURN false; END IF;
  RETURN (v_rank = 3 AND t_rank <= 2) OR (v_rank = 4 AND t_rank <= 3);
END $$;

-- Caller-only wrapper for RLS policies and "can I see this?" checks: answers only for auth.uid().
CREATE OR REPLACE FUNCTION public.can_view_employee_wage(_target_user_id uuid, _location_id uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public._can_view_employee_wage(auth.uid(), _target_user_id, _location_id)
$$;

REVOKE ALL ON FUNCTION public._wage_ladder_rank(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._wage_ladder_rank_of(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._can_view_employee_wage(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_view_employee_wage(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._wage_ladder_rank(text), public._wage_ladder_rank_of(uuid),
  public._can_view_employee_wage(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.can_view_employee_wage(uuid, uuid) TO authenticated, service_role;

-- Salary period visible to the caller: they may see that person's pay at one of the period's stores.
CREATE OR REPLACE FUNCTION public._can_view_salary(_salary_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.employee_salary es
                   JOIN public.employee_salary_split sp ON sp.salary_id = es.id
                  WHERE es.id = _salary_id
                    AND public._can_view_employee_wage(auth.uid(), es.user_id, sp.location_id))
      OR EXISTS (SELECT 1 FROM public.employee_salary es WHERE es.id = _salary_id AND es.user_id = auth.uid())
$$;
REVOKE ALL ON FUNCTION public._can_view_salary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_view_salary(uuid) TO authenticated, service_role;

-- Access: read follows the ladder. No direct writes from the app: only the checked RPCs and the service role.
ALTER TABLE public.employee_salary ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_salary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.employee_salary TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_salary TO service_role;
DROP POLICY IF EXISTS "Admins read salaries at their stores" ON public.employee_salary;
DROP POLICY IF EXISTS "Salary follows the wage ladder" ON public.employee_salary;
CREATE POLICY "Salary follows the wage ladder" ON public.employee_salary
  FOR SELECT TO authenticated USING (public._can_view_salary(id));

ALTER TABLE public.employee_salary_split ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_salary_split FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.employee_salary_split TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_salary_split TO service_role;
DROP POLICY IF EXISTS "Salary split follows the wage ladder" ON public.employee_salary_split;
CREATE POLICY "Salary split follows the wage ladder" ON public.employee_salary_split
  FOR SELECT TO authenticated USING (public._can_view_salary(salary_id));

-- wage_history reads follow the same ladder (was: admin-and-above, every store). Writes unchanged.
DROP POLICY IF EXISTS "Admins can view all wage history" ON public.wage_history;
DROP POLICY IF EXISTS "Wage history follows the wage ladder" ON public.wage_history;
CREATE POLICY "Wage history follows the wage ladder" ON public.wage_history
  FOR SELECT TO authenticated USING (public.can_view_employee_wage(user_id, NULL));

-- 3) Guards: today forward only, no overlaps, started periods only end, started splits never change, total = 100.
-- Our own SECURITY DEFINER code (deactivation trigger, tests seeding history) may set
-- app.employee_salary_internal = 'on' for its transaction; app roles can never use it.
CREATE OR REPLACE FUNCTION public._employee_salary_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_internal boolean := coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
                        AND current_user NOT IN ('authenticated', 'anon');
  v_today date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT v_internal AND OLD.effective_from < public.business_date(OLD.location_id)
       AND OLD.effective_to IS DISTINCT FROM OLD.effective_from - 1 THEN
      RAISE EXCEPTION 'a salary that already started can only be ended, not deleted (past labor stays as booked)' USING ERRCODE = '22023';
    END IF;
    RETURN OLD;
  END IF;

  NEW.updated_at := now();
  IF NOT v_internal THEN
    v_today := public.business_date(NEW.location_id);
    IF TG_OP = 'INSERT' THEN
      IF NEW.effective_from < v_today THEN
        RAISE EXCEPTION 'salary start date must be today or later (store time) so past labor never changes' USING ERRCODE = '22023';
      END IF;
    ELSE
      IF OLD.effective_from < v_today AND (NEW.user_id, NEW.location_id, NEW.weekly_salary, NEW.effective_from)
           IS DISTINCT FROM (OLD.user_id, OLD.location_id, OLD.weekly_salary, OLD.effective_from) THEN
        RAISE EXCEPTION 'a salary that already started can only be ended; add a new salary from today for a raise' USING ERRCODE = '22023';
      END IF;
      IF NEW.effective_from <> OLD.effective_from AND NEW.effective_from < v_today THEN
        RAISE EXCEPTION 'salary start date must be today or later (store time)' USING ERRCODE = '22023';
      END IF;
      IF NEW.effective_to IS DISTINCT FROM OLD.effective_to AND OLD.effective_to IS NOT NULL AND OLD.effective_to < v_today - 1 THEN
        RAISE EXCEPTION 'a salary that already ended in the past cannot be changed' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF NEW.effective_to IS NOT NULL AND NEW.effective_to < v_today - 1
       AND (TG_OP = 'INSERT' OR NEW.effective_to IS DISTINCT FROM OLD.effective_to) THEN
      RAISE EXCEPTION 'salary can only end yesterday or later (store time) so finished days never change' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.employee_salary o
              WHERE o.user_id = NEW.user_id AND o.id <> NEW.id
                AND (o.effective_to IS NULL OR o.effective_to >= o.effective_from)        -- skip empty rows
                AND (NEW.effective_to IS NULL OR NEW.effective_to >= NEW.effective_from)
                AND o.effective_from <= coalesce(NEW.effective_to, 'infinity'::date)
                AND NEW.effective_from <= coalesce(o.effective_to, 'infinity'::date)) THEN
    RAISE EXCEPTION 'this person already has a salary on some of those days' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._employee_salary_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_employee_salary_guard ON public.employee_salary;
CREATE TRIGGER trg_employee_salary_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.employee_salary
  FOR EACH ROW EXECUTE FUNCTION public._employee_salary_guard();

-- A started period's split is history: it never changes (save a new split from today instead).
CREATE OR REPLACE FUNCTION public._employee_salary_split_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_internal boolean := coalesce(current_setting('app.employee_salary_internal', true), '') = 'on'
                        AND current_user NOT IN ('authenticated', 'anon');
  v_sid uuid; r record;
BEGIN
  IF TG_OP = 'DELETE' THEN v_sid := OLD.salary_id; ELSE v_sid := NEW.salary_id; END IF;
  IF TG_OP = 'UPDATE' AND NEW.salary_id <> OLD.salary_id THEN
    RAISE EXCEPTION 'a store share cannot move to another salary' USING ERRCODE = '22023';
  END IF;
  IF NOT v_internal THEN
    SELECT es.effective_from, es.location_id INTO r FROM public.employee_salary es WHERE es.id = v_sid;
    IF FOUND AND r.effective_from < public.business_date(r.location_id) THEN
      RAISE EXCEPTION 'a store split that already started cannot change; save a new split from today (past days keep what was booked)' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._employee_salary_split_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_employee_salary_split_guard ON public.employee_salary_split;
CREATE TRIGGER trg_employee_salary_split_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.employee_salary_split
  FOR EACH ROW EXECUTE FUNCTION public._employee_salary_split_guard();

-- At commit: every salary period's shares total exactly 100.00 and include its home store.
CREATE OR REPLACE FUNCTION public._employee_salary_split_total_check()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_sid uuid; v_home uuid; v_total numeric;
BEGIN
  IF TG_TABLE_NAME = 'employee_salary' THEN
    v_sid := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    v_sid := OLD.salary_id;
  ELSE
    v_sid := NEW.salary_id;
  END IF;
  SELECT es.location_id INTO v_home FROM public.employee_salary es WHERE es.id = v_sid;
  IF NOT FOUND THEN RETURN NULL; END IF;   -- period deleted in the same transaction
  SELECT coalesce(sum(sp.percentage), 0) INTO v_total FROM public.employee_salary_split sp WHERE sp.salary_id = v_sid;
  IF v_total <> 100 THEN
    RAISE EXCEPTION 'salary store split must add up to exactly 100%% (it adds up to %)', v_total USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary_split sp WHERE sp.salary_id = v_sid AND sp.location_id = v_home) THEN
    RAISE EXCEPTION 'salary home store must be one of its split stores' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public._employee_salary_split_total_check() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_employee_salary_split_total ON public.employee_salary_split;
CREATE CONSTRAINT TRIGGER trg_employee_salary_split_total
  AFTER INSERT OR UPDATE OR DELETE ON public.employee_salary_split
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public._employee_salary_split_total_check();
DROP TRIGGER IF EXISTS trg_employee_salary_has_split ON public.employee_salary;
CREATE CONSTRAINT TRIGGER trg_employee_salary_has_split
  AFTER INSERT OR UPDATE OF location_id ON public.employee_salary
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public._employee_salary_split_total_check();

-- 4) Deactivate / reactivate. Deactivate: open periods end today (today's salary already posted at the start of the
-- day); a period that hadn't started becomes empty. Reactivate: the latest period ended that way comes back --
-- reopened when there is no gap, otherwise a new period (same salary + split) from the reactivation day
-- (the inactive days stay at $0, never backfilled).
CREATE OR REPLACE FUNCTION public._employee_salary_on_active_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_today date; v_new uuid;
BEGIN
  IF NEW.is_active IS NOT DISTINCT FROM OLD.is_active THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary s WHERE s.user_id = NEW.id) THEN RETURN NEW; END IF;
  PERFORM set_config('app.employee_salary_internal', 'on', true);

  IF coalesce(OLD.is_active, true) AND NOT coalesce(NEW.is_active, true) THEN
    FOR r IN SELECT s.* FROM public.employee_salary s WHERE s.user_id = NEW.id ORDER BY s.effective_from LOOP
      v_today := public.business_date(r.location_id);
      CONTINUE WHEN r.effective_to IS NOT NULL AND r.effective_to <= v_today;
      UPDATE public.employee_salary s
         SET effective_to = CASE WHEN r.effective_from > v_today THEN r.effective_from - 1 ELSE v_today END,
             ended_by_deactivation = true
       WHERE s.id = r.id;
    END LOOP;
  ELSIF NOT coalesce(OLD.is_active, true) AND coalesce(NEW.is_active, true) THEN
    SELECT s.* INTO r FROM public.employee_salary s
     WHERE s.user_id = NEW.id AND s.ended_by_deactivation
     ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1;
    IF FOUND THEN
      v_today := public.business_date(r.location_id);
      IF r.effective_to >= v_today - 1 OR r.effective_from >= v_today THEN
        UPDATE public.employee_salary s SET effective_to = NULL, ended_by_deactivation = false WHERE s.id = r.id;
      ELSE
        UPDATE public.employee_salary s SET ended_by_deactivation = false WHERE s.id = r.id;
        INSERT INTO public.employee_salary (user_id, location_id, weekly_salary, effective_from, created_by)
        VALUES (r.user_id, r.location_id, r.weekly_salary, v_today, auth.uid())
        RETURNING id INTO v_new;
        INSERT INTO public.employee_salary_split (salary_id, location_id, percentage)
        SELECT v_new, sp.location_id, sp.percentage FROM public.employee_salary_split sp WHERE sp.salary_id = r.id;
      END IF;
    END IF;
  END IF;

  PERFORM set_config('app.employee_salary_internal', 'off', true);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._employee_salary_on_active_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_zz_employee_salary_active ON public.profiles;
CREATE TRIGGER trg_zz_employee_salary_active
  AFTER UPDATE OF is_active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._employee_salary_on_active_change();

-- 5) The one salary math.
-- Open = not a closed weekday in location_hours and not a Store Closure / repeating holiday (0143).
CREATE OR REPLACE FUNCTION public._salary_store_open(_location_id uuid, _date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _location_id IS NOT NULL AND _date IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.location_hours lh
                      WHERE lh.location_id = _location_id
                        AND lh.day_of_week = extract(dow FROM _date)::int
                        AND lh.is_closed)
     AND NOT public._is_store_closed(_location_id, _date)
$$;

-- Open days in the store's labor workweek holding _date (labor_rules.workweek_start_dow, 0 = Sunday, default 1 = Monday).
CREATE OR REPLACE FUNCTION public._salary_week_open_days(_location_id uuid, _date date)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH w AS (
    SELECT _date - ((extract(dow FROM _date)::int
                     - coalesce((SELECT lr.workweek_start_dow::int FROM public.labor_rules lr
                                  WHERE lr.location_id = _location_id ORDER BY lr.created_at LIMIT 1), 1) + 7) % 7) AS ws
  )
  SELECT count(*)::int FROM w, generate_series(0, 6) i
   WHERE public._salary_store_open(_location_id, w.ws + i)
$$;

-- Each salaried person's posted salary for one store-day: weekly_salary x that period's share for this store
-- / this store's open days that week; $0 (no row) when closed. The period covering the date decides the amount
-- and the share, so raises and split changes only move days from their start date on.
CREATE OR REPLACE FUNCTION public._salary_people_for_date(_location_id uuid, _date date)
RETURNS TABLE(user_id uuid, salary_id uuid, amount numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_n int;
BEGIN
  IF _location_id IS NULL OR _date IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary es
                   JOIN public.employee_salary_split sp ON sp.salary_id = es.id
                  WHERE sp.location_id = _location_id AND es.effective_from <= _date
                    AND (es.effective_to IS NULL OR es.effective_to >= _date)) THEN RETURN; END IF;
  IF NOT public._salary_store_open(_location_id, _date) THEN RETURN; END IF;
  v_n := public._salary_week_open_days(_location_id, _date);
  IF coalesce(v_n, 0) = 0 THEN RETURN; END IF;
  RETURN QUERY
    SELECT es.user_id, es.id, round(es.weekly_salary * sp.percentage / 100 / v_n, 2)
      FROM public.employee_salary es
      JOIN public.employee_salary_split sp ON sp.salary_id = es.id
     WHERE sp.location_id = _location_id AND es.effective_from <= _date
       AND (es.effective_to IS NULL OR es.effective_to >= _date);
END $$;

CREATE OR REPLACE FUNCTION public._salary_labor_for_date(_location_id uuid, _date date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(sum(p.amount), 0)::numeric FROM public._salary_people_for_date(_location_id, _date) p
$$;

-- Salaried on that date (any store): their own punches / shifts cost $0 hourly.
CREATE OR REPLACE FUNCTION public._salary_covers_user(_user_id uuid, _date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.employee_salary es
                  WHERE es.user_id = _user_id AND es.effective_from <= _date
                    AND (es.effective_to IS NULL OR es.effective_to >= _date))
$$;

-- Hourly punch cost (incl. OT premium) that salaried people put on this store-day. Punch-clock stores only
-- (register-labor stores get their cost from the POS). 0 without reading punches when nobody is salaried that day.
CREATE OR REPLACE FUNCTION public._salary_hourly_offset(_location_id uuid, _date date, _live boolean)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v numeric;
BEGIN
  IF _location_id IS NULL OR _date IS NULL THEN RETURN 0; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary es
                  WHERE es.effective_from <= _date AND (es.effective_to IS NULL OR es.effective_to >= _date)) THEN
    RETURN 0;
  END IF;
  IF public.labor_source_for(_location_id) IS DISTINCT FROM 'punch_clock' THEN RETURN 0; END IF;
  SELECT coalesce(sum(coalesce(u.cost, 0) + coalesce(u.premium_cost, 0)), 0) INTO v
    FROM public.labor_day_user_totals(_location_id, _date, _live) u
   WHERE public._salary_covers_user(u.user_id, _date);
  RETURN round(coalesce(v, 0), 2);
END $$;

-- What a store-day's labor cost moves by: + salary posted there - salaried people's hourly punch cost there.
CREATE OR REPLACE FUNCTION public._salary_labor_adjustment(_location_id uuid, _date date, _live boolean)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF _location_id IS NULL OR _date IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.employee_salary es
        WHERE es.effective_from <= _date AND (es.effective_to IS NULL OR es.effective_to >= _date)) THEN
    RETURN 0;
  END IF;
  RETURN public._salary_labor_for_date(_location_id, _date) - public._salary_hourly_offset(_location_id, _date, _live);
END $$;

REVOKE ALL ON FUNCTION public._salary_store_open(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_week_open_days(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_people_for_date(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_labor_for_date(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_covers_user(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_hourly_offset(uuid, date, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._salary_labor_adjustment(uuid, date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._salary_store_open(uuid, date), public._salary_week_open_days(uuid, date),
  public._salary_people_for_date(uuid, date), public._salary_labor_for_date(uuid, date),
  public._salary_covers_user(uuid, date), public._salary_hourly_offset(uuid, date, boolean),
  public._salary_labor_adjustment(uuid, date, boolean) TO service_role;

-- 6) App RPCs.
-- Caller may set / end this person's salary on these stores: service role, or an admin / org admin (ladder rank >= 4)
-- who may see this person's pay (the ladder) and has access to every one of the stores (a super admin has all stores).
CREATE OR REPLACE FUNCTION public._salary_can_manage(_user_id uuid, _location_ids uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(auth.role(), '') = 'service_role'
      OR (auth.uid() IS NOT NULL
          AND coalesce(public._wage_ladder_rank_of(auth.uid()), 0) >= 4
          AND public._can_view_employee_wage(auth.uid(), _user_id, NULL)
          AND coalesce(array_length(_location_ids, 1), 0) > 0
          AND NOT EXISTS (SELECT 1 FROM unnest(_location_ids) l(id)
                           WHERE l.id IS NULL
                              OR NOT (public.is_super_admin(auth.uid()) OR public.has_location_access(auth.uid(), l.id))))
$$;
REVOKE ALL ON FUNCTION public._salary_can_manage(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

-- Put someone on salary, give a raise, or change the store split, from a start date (today or later, store time).
-- _splits = [{"location_id": "...", "percentage": 33.3}, ...]: the person's stores, each > 0%, at most 2 decimals,
-- total exactly 100. Their earlier period ends the day before (keeps its amount and split forever); a not-yet-started
-- one is replaced. No catch-up math: the new amount only applies from its start date.
CREATE OR REPLACE FUNCTION public.save_employee_salary(_user_id uuid, _weekly_salary numeric, _effective_from date, _splits jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_id uuid; v_locs uuid[]; v_total numeric; v_n int; v_distinct int; v_bad int;
BEGIN
  IF _user_id IS NULL OR _effective_from IS NULL
     OR _weekly_salary IS NULL OR _weekly_salary <= 0 OR _weekly_salary > 100000
     OR _splits IS NULL OR jsonb_typeof(_splits) <> 'array' OR jsonb_array_length(_splits) = 0 THEN
    RAISE EXCEPTION 'enter a weekly salary above $0, a start date and at least one store' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(s.loc ORDER BY s.pct DESC, s.ord), sum(s.pct), count(*), count(DISTINCT s.loc),
         count(*) FILTER (WHERE s.loc IS NULL OR s.pct IS NULL OR s.pct <= 0 OR s.pct > 100 OR s.pct <> round(s.pct, 2))
    INTO v_locs, v_total, v_n, v_distinct, v_bad
    FROM (SELECT nullif(x.e->>'location_id', '')::uuid AS loc, (x.e->>'percentage')::numeric AS pct, x.ord
            FROM jsonb_array_elements(_splits) WITH ORDINALITY AS x(e, ord)) s;
  IF v_bad > 0 OR v_distinct <> v_n THEN
    RAISE EXCEPTION 'each store needs one share above 0%% and up to 100%% (at most 2 decimals)' USING ERRCODE = '22023';
  END IF;
  IF v_total <> 100 THEN
    RAISE EXCEPTION 'store split must add up to exactly 100%% (it adds up to %)', v_total USING ERRCODE = '22023';
  END IF;
  IF NOT public._salary_can_manage(_user_id, v_locs) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_locs) l(id)
              WHERE NOT EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.user_id = _user_id AND ul.location_id = l.id)) THEN
    RAISE EXCEPTION 'every store in the split must be one of this person''s stores' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce((SELECT p.is_active FROM public.profiles p WHERE p.id = _user_id), false) THEN
    RAISE EXCEPTION 'this person is inactive' USING ERRCODE = '22023';
  END IF;
  IF _effective_from < public.business_date(v_locs[1]) THEN
    RAISE EXCEPTION 'salary start date must be today or later (store time) so past labor never changes' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.profiles p WHERE p.id = _user_id FOR UPDATE;  -- one save per person at a time
  FOR r IN SELECT s.* FROM public.employee_salary s
            WHERE s.user_id = _user_id AND (s.effective_to IS NULL OR s.effective_to >= _effective_from)
              AND (s.effective_to IS NULL OR s.effective_to >= s.effective_from) LOOP
    IF NOT public._salary_can_manage(_user_id,
             ARRAY(SELECT sp.location_id FROM public.employee_salary_split sp WHERE sp.salary_id = r.id)) THEN
      RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
    END IF;
    IF r.effective_from >= _effective_from THEN
      DELETE FROM public.employee_salary s WHERE s.id = r.id;
    ELSE
      UPDATE public.employee_salary s SET effective_to = _effective_from - 1, ended_by_deactivation = false WHERE s.id = r.id;
    END IF;
  END LOOP;

  INSERT INTO public.employee_salary (user_id, location_id, weekly_salary, effective_from, created_by)
  VALUES (_user_id, v_locs[1], round(_weekly_salary, 2), _effective_from, auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.employee_salary_split (salary_id, location_id, percentage)
  SELECT v_id, nullif(x.e->>'location_id', '')::uuid, (x.e->>'percentage')::numeric
    FROM jsonb_array_elements(_splits) x(e);
  RETURN v_id;
END $$;

-- Back to hourly: salary stops after _last_day (yesterday or later, store time). A salary that hasn't started is removed.
CREATE OR REPLACE FUNCTION public.end_employee_salary(_user_id uuid, _last_day date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_n int := 0;
BEGIN
  IF _user_id IS NULL OR _last_day IS NULL THEN RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023'; END IF;
  FOR r IN SELECT s.* FROM public.employee_salary s
            WHERE s.user_id = _user_id AND (s.effective_to IS NULL OR s.effective_to > _last_day)
              AND (s.effective_to IS NULL OR s.effective_to >= s.effective_from) LOOP
    IF NOT public._salary_can_manage(_user_id,
             ARRAY(SELECT sp.location_id FROM public.employee_salary_split sp WHERE sp.salary_id = r.id)) THEN
      RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
    END IF;
    IF r.effective_from > _last_day THEN
      DELETE FROM public.employee_salary s WHERE s.id = r.id;
    ELSE
      UPDATE public.employee_salary s SET effective_to = _last_day, ended_by_deactivation = false WHERE s.id = r.id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- Schedule Labor row: the server's salary dollars per day for a store and who is salaried (their shifts cost $0).
-- Manager / admin / org admin at the store (ladder rank >= 3), or the service role. Each person's salary is only
-- counted (and listed) when the caller may see that person's pay -- hidden people stay at the hidden hourly rate,
-- exactly like hidden hourly wages in get_current_wages_batch.
CREATE OR REPLACE FUNCTION public.get_salary_labor(_location_id uuid, _start date, _end date)
RETURNS TABLE(labor_date date, salary_dollars numeric, salaried_user_ids uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_all boolean := coalesce(auth.role(), '') = 'service_role';
BEGIN
  IF _location_id IS NULL OR _start IS NULL OR _end IS NULL OR _end < _start OR _end - _start > 62 THEN
    RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_all
          OR (auth.uid() IS NOT NULL AND coalesce(public._wage_ladder_rank_of(auth.uid()), 0) >= 3
              AND (public.is_super_admin(auth.uid()) OR public.has_location_access(auth.uid(), _location_id)))) THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salary es
                  WHERE es.effective_from <= _end AND (es.effective_to IS NULL OR es.effective_to >= _start)) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT g::date,
           coalesce((SELECT sum(p.amount) FROM public._salary_people_for_date(_location_id, g::date) p
                      WHERE v_all OR public._can_view_employee_wage(auth.uid(), p.user_id, _location_id)), 0)::numeric,
           ARRAY(SELECT DISTINCT es.user_id FROM public.employee_salary es
                  WHERE es.effective_from <= g::date AND (es.effective_to IS NULL OR es.effective_to >= g::date)
                    AND (EXISTS (SELECT 1 FROM public.employee_salary_split sp
                                  WHERE sp.salary_id = es.id AND sp.location_id = _location_id)
                         OR EXISTS (SELECT 1 FROM public.user_locations ul
                                     WHERE ul.user_id = es.user_id AND ul.location_id = _location_id))
                    AND (v_all OR public._can_view_employee_wage(auth.uid(), es.user_id, _location_id))
                  ORDER BY es.user_id)
      FROM generate_series(_start::timestamp, _end::timestamp, interval '1 day') g;
END $$;

REVOKE ALL ON FUNCTION public.save_employee_salary(uuid, numeric, date, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.end_employee_salary(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_salary_labor(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_employee_salary(uuid, numeric, date, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.end_employee_salary(uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_salary_labor(uuid, date, date) TO authenticated, service_role;

-- 7) Hourly wage reads. Option A (Jordan 2026-12-12): ONE internal real-wage helper for pay / labor math
-- (_wage_for_labor, service role only, no ladder) and the ladder only where a wage is SHOWN.
-- Real hourly wage on a date: latest wage_history row on/before it -> profiles.hourly_wage -> 15.00.
-- Exactly the math get_current_wage has always used (same queries, same order, same fallback).
CREATE OR REPLACE FUNCTION public._wage_for_labor(_user_id uuid, _date date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
DECLARE v_wage numeric;
BEGIN
  SELECT hourly_wage INTO v_wage FROM public.wage_history
   WHERE user_id = _user_id AND effective_date <= _date
   ORDER BY effective_date DESC LIMIT 1;
  IF v_wage IS NULL THEN
    SELECT hourly_wage INTO v_wage FROM public.profiles WHERE id = _user_id;
  END IF;
  RETURN COALESCE(v_wage, 15.00);
END;
$function$;
REVOKE ALL ON FUNCTION public._wage_for_labor(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._wage_for_labor(uuid, date) TO service_role;

-- Display read: live body (read 2026-12-12) + only the lines marked 0144. No PG_CONTEXT: the ladder decides,
-- _wage_for_labor answers. Hidden wages answer exactly what they answered before for people who could not see
-- them (15.00, or the store blended rate for a scheduling manager).
CREATE OR REPLACE FUNCTION public.get_current_wage(p_user_id uuid, p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_loc uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id
     AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NULL OR NOT public.has_location_access(auth.uid(), v_loc) THEN RETURN 15.00; END IF;
    RETURN public.store_blended_rate(v_loc, p_date);
  END IF;
  IF auth.uid() IS NULL THEN RETURN 15.00; END IF;                                             -- 0144 (same answer as before)
  IF auth.uid() <> p_user_id AND NOT public._can_view_employee_wage(auth.uid(), p_user_id, _location_id) THEN  -- 0144 the ladder
    RETURN 15.00;                                                                               -- 0144
  END IF;                                                                                       -- 0144
  RETURN public._wage_for_labor(p_user_id, p_date);                                             -- 0144 (same math, one place)
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_current_wages_batch(p_user_ids uuid[], p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, hourly_wage numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_privileged boolean; v_sm boolean; v_loc uuid; v_blend numeric := 15.00;
BEGIN
  v_privileged := auth.uid() IS NOT NULL AND public.has_role_or_higher(auth.uid(), 'manager');
  v_sm := auth.uid() IS NOT NULL AND NOT v_privileged
          AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role;
  IF v_sm THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NOT NULL AND public.has_location_access(auth.uid(), v_loc) THEN
      v_blend := public.store_blended_rate(v_loc, p_date);
    END IF;
  END IF;
  RETURN QUERY
  SELECT
    u.id AS user_id,
    CASE WHEN u.id = auth.uid() OR public._can_view_employee_wage(auth.uid(), u.id, _location_id) THEN  -- 0144 the ladder
      COALESCE(
        (SELECT wh.hourly_wage FROM wage_history wh
          WHERE wh.user_id = u.id AND wh.effective_date <= p_date
          ORDER BY wh.effective_date DESC LIMIT 1),
        p.hourly_wage, 15.00)
    WHEN v_sm THEN v_blend
    ELSE 15.00 END AS hourly_wage
  FROM unnest(p_user_ids) AS u(id)
  LEFT JOIN profiles p ON p.id = u.id;
END;
$function$;

-- 7b) Schedule screens (Jordan 2026-12-12): per-person dollars follow the ladder; day / week totals stay real.
-- Authoritative "may I see this person's pay?" per person, plus the real wage ONLY where the answer is yes.
-- can_view = false -> hourly_wage NULL (never a placeholder), so the app can't mistake a hidden 15.00 for a real one.
CREATE OR REPLACE FUNCTION public.get_visible_wages_batch(p_user_ids uuid[], p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, can_view boolean, hourly_wage numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
  SELECT u.id, v.ok, CASE WHEN v.ok THEN public._wage_for_labor(u.id, coalesce(p_date, CURRENT_DATE)) END
    FROM (SELECT DISTINCT x.id FROM unnest(coalesce(p_user_ids, '{}'::uuid[])) x(id) WHERE x.id IS NOT NULL) u
    CROSS JOIN LATERAL (SELECT auth.uid() IS NOT NULL
                          AND (u.id = auth.uid() OR public._can_view_employee_wage(auth.uid(), u.id, _location_id)) AS ok) v
$function$;
REVOKE ALL ON FUNCTION public.get_visible_wages_batch(uuid[], date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visible_wages_batch(uuid[], date, uuid) TO authenticated, service_role;

-- Real labor of the people the caller may NOT see, per store-day, never per person: scheduled hours, scheduled
-- hourly cost (real wage on the shift date via _wage_for_labor, $0 while salaried, labor_week_pay per schedule week
-- = the same pay rules / weekly OT grouping as the schedule Labor row and _schedule_week_labor_check) + their
-- posted salary that day. The app prices the people it CAN see itself (incl. unsaved edits) and adds this, so
-- Day / Week totals = real cost for every viewer. Anyone schedule totals were shown to before (manager or higher)
-- with access to the store (super admin: every store); everyone else gets no rows.
CREATE OR REPLACE FUNCTION public.get_schedule_hidden_labor(_location_id uuid, _start date, _end date)
 RETURNS TABLE(labor_date date, hidden_hours numeric, hidden_dollars numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
DECLARE v_uid uuid := auth.uid(); v_rules jsonb;
BEGIN
  IF _location_id IS NULL OR _start IS NULL OR _end IS NULL OR _end < _start OR _end - _start > 62 THEN
    RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role_or_higher(v_uid, 'manager')
     OR NOT (public.is_super_admin(v_uid) OR public.has_location_access(v_uid, _location_id)) THEN
    RETURN;
  END IF;
  SELECT to_jsonb(lr) INTO v_rules FROM public.labor_rules lr WHERE lr.location_id = _location_id;
  RETURN QUERY
  WITH wk AS (
    SELECT s.id FROM public.schedules s
     WHERE s.location_id = _location_id AND s.week_start_date BETWEEN _start - 6 AND _end
  ), hs AS (
    SELECT ss.schedule_id, ss.user_id, ss.shift_date, ss.start_time, ss.end_time
      FROM public.scheduled_shifts ss JOIN wk ON wk.id = ss.schedule_id
     WHERE ss.user_id IS NOT NULL AND ss.user_id <> v_uid
       AND NOT coalesce(ss.is_time_off, false) AND NOT coalesce(ss.is_phantom, false)
       AND NOT public._can_view_employee_wage(v_uid, ss.user_id, _location_id)
  ), pay AS (
    SELECT public.labor_week_pay(jsonb_agg(jsonb_build_object(
             'user_id', hs.user_id, 'shift_date', hs.shift_date, 'start_time', hs.start_time, 'end_time', hs.end_time,
             'wage', CASE WHEN public._salary_covers_user(hs.user_id, hs.shift_date) THEN 0
                          ELSE public._wage_for_labor(hs.user_id, hs.shift_date) END)), v_rules) AS p
      FROM hs GROUP BY hs.schedule_id
  ), dl AS (
    SELECT (x->>'date')::date AS d, sum((x->>'hours')::numeric) AS h, sum((x->>'cost')::numeric) AS c
      FROM pay CROSS JOIN LATERAL jsonb_array_elements(pay.p->'days') x GROUP BY 1
  )
  SELECT g::date,
         coalesce(dl.h, 0)::numeric,
         (coalesce(dl.c, 0)
          + coalesce((SELECT sum(sp.amount) FROM public._salary_people_for_date(_location_id, g::date) sp
                       WHERE sp.user_id <> v_uid AND NOT public._can_view_employee_wage(v_uid, sp.user_id, _location_id)), 0))::numeric
    FROM generate_series(_start::timestamp, _end::timestamp, interval '1 day') g
    LEFT JOIN dl ON dl.d = g::date
   ORDER BY 1;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_schedule_hidden_labor(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_schedule_hidden_labor(uuid, date, date) TO authenticated, service_role;

-- 8) Server labor functions: live bodies (2026-12-11, unchanged on 2026-12-12) + only the lines marked 0144. CREATE OR REPLACE keeps grants.

CREATE OR REPLACE FUNCTION public._store_labor(_location_id uuid, _date date, _live boolean)
 RETURNS TABLE(source text, hours numeric, cost numeric, net_sales numeric, labor_pct numeric, is_live boolean, as_of timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_src text; v_today date; v_h numeric; v_c numeric; v_net numeric;
  v_live boolean := false; v_asof timestamptz; lc record;
  v_adj numeric;  -- 0144 salary
BEGIN
  IF _location_id IS NULL OR _date IS NULL THEN RETURN; END IF;
  v_src := public.labor_source_for(_location_id);
  v_today := public.business_date(_location_id);

  SELECT sc.net_sales INTO v_net FROM public.sales_cache sc
   WHERE sc.location_id = _location_id AND sc.sale_date = _date
   ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;

  IF v_src <> 'punch_clock' THEN
    SELECT l.labor_hours, l.labor_cost, l.fetched_at INTO v_h, v_c, v_asof
      FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = v_src;
    v_live := (_date = v_today);
  ELSIF _date = v_today THEN
    SELECT t.hours, t.cost INTO v_h, v_c FROM public.labor_day_totals(_location_id, _date, _live) t;
    v_live := coalesce(_live, false);
    v_asof := now();
  ELSIF _date >= public.labor_new_rule_start() THEN
    SELECT l.* INTO lc FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = 'punch_clock';
    IF FOUND AND NOT coalesce(lc.is_stale, false) THEN
      v_h := lc.labor_hours; v_c := lc.labor_cost; v_asof := lc.fetched_at;
    ELSE
      SELECT t.hours, t.cost INTO v_h, v_c FROM public.labor_day_totals(_location_id, _date, false) t;
      v_asof := now();
    END IF;
  ELSE
    SELECT l.* INTO lc FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = _date AND l.source = 'punch_clock';
    IF FOUND AND NOT coalesce(lc.is_stale, false) AND coalesce(lc.labor_hours, 0) > 0 THEN
      v_h := lc.labor_hours; v_c := lc.labor_cost; v_asof := lc.fetched_at;
    ELSE
      SELECT t.hours, t.cost INTO v_h, v_c FROM public._legacy_labor_totals_for_date(_location_id, _date, false) t;
      v_asof := now();
    END IF;
  END IF;

  -- 0144 salary: + the store's posted daily salary, - salaried people's own hourly punch cost.
  -- Exactly 0 when nobody has a salary row covering this date, so every other store/day is unchanged.
  IF _date >= public.labor_new_rule_start() THEN
    v_adj := public._salary_labor_adjustment(_location_id, _date, CASE WHEN _date = v_today THEN _live ELSE false END);
    IF v_adj <> 0 THEN v_c := coalesce(v_c, 0) + v_adj; END IF;
  END IF;

  source := v_src; hours := v_h; cost := v_c; net_sales := v_net;
  labor_pct := CASE WHEN v_c IS NULL OR coalesce(v_net, 0) = 0 THEN NULL ELSE v_c / v_net * 100 END;
  is_live := v_live; as_of := v_asof;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public._labor_pace_core(_location_id uuid, _date date, _smart boolean, _position boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_svc boolean := coalesce(auth.role(), '') = 'service_role';
  v_mgr boolean; v_tm boolean; v_dev boolean;
  v_now timestamptz := now();
  v_today date; v_date date; v_tz text; v_src text; v_mode text := 'live';
  v_sched_only boolean := false; v_asof timestamptz; v_ws timestamptz; v_we timestamptz;
  v_wh numeric; v_wc numeric; t record;
  v_sales record; v_goal numeric; v_pace numeric; v_psales numeric; v_psrc text; v_local timestamp;
  v_g jsonb; v_d jsonb; v_target numeric; v_pc numeric; v_pct numeric; v_status text;
  v_band numeric := public._labor_pace_on_track_band();
  v_smart boolean := false; v_use_pos boolean := false; v_close_at timestamptz; v_bandtxt text; v_dow int;
  v_sal numeric := 0; v_salh numeric := 0;  -- 0144 salary
BEGIN
  IF _location_id IS NULL THEN RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023'; END IF;
  v_mgr := coalesce(v_uid IS NOT NULL AND public.has_role_or_higher(v_uid, 'shift_manager')
             AND (public.is_super_admin(v_uid) OR public.has_location_access(v_uid, _location_id)
                  OR public.has_brand_access_via_location(v_uid, _location_id)), false);
  v_tm := NOT v_mgr AND coalesce(v_uid IS NOT NULL AND public.has_role_or_higher(v_uid, 'team_member')
             AND public.has_location_access(v_uid, _location_id)
             AND public._org_role_permission_enabled(_location_id, 'team_member', 'view_sales'), false);
  v_dev := coalesce(v_uid IS NOT NULL AND public.punch_device_location(v_uid) = _location_id, false);
  IF NOT (v_svc OR v_mgr OR v_tm OR v_dev) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  v_today := public.business_date(_location_id);
  v_date := coalesce(_date, v_today);
  IF NOT (v_svc OR v_mgr) AND v_date <> v_today THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  SELECT ls.timezone INTO v_tz FROM public.location_settings ls WHERE ls.location_id = _location_id;
  v_tz := coalesce(v_tz, 'America/Los_Angeles');
  v_src := public.labor_source_for(_location_id);

  IF v_date < public.labor_new_rule_start() OR v_date < v_today
     OR _location_id = '5ce2f74e-7292-4ccd-84c1-7b8b28e4bc0d'::uuid THEN  -- Virginia St
    RETURN jsonb_build_object('location_id', _location_id, 'business_date', v_date, 'source', v_src,
                              'timezone', v_tz, 'mode', 'unavailable');
  END IF;

  SELECT w.start_at, w.end_at INTO v_ws, v_we FROM public.business_day_window(_location_id, v_date) w;

  IF v_date > v_today THEN
    v_sched_only := true; v_mode := 'schedule_only';
  ELSIF v_src = 'punch_clock' THEN
    SELECT x.hours, x.cost INTO v_wh, v_wc FROM public.labor_day_totals(_location_id, v_date, true) x;
    v_asof := v_now;
  ELSE
    SELECT l.labor_hours, l.labor_cost, l.fetched_at INTO v_wh, v_wc, v_asof
      FROM public.labor_cache l
     WHERE l.location_id = _location_id AND l.labor_date = v_date AND l.source = v_src;
    IF v_asof IS NULL OR v_now - v_asof > interval '30 minutes' THEN
      v_sched_only := true; v_mode := 'schedule_only';
    END IF;
  END IF;

  -- 0144 salary: the store's daily salary posts at the start of each open day; salaried people's own
  -- punches and remaining shifts cost $0 (no double count). All 0 when nobody is salaried that day.
  v_sal := public._salary_labor_for_date(_location_id, v_date);
  IF NOT v_sched_only THEN
    v_salh := public._salary_hourly_offset(_location_id, v_date, true);
    IF v_sal - v_salh <> 0 THEN v_wc := coalesce(v_wc, 0) + v_sal - v_salh; END IF;
  END IF;

  SELECT sc.* INTO v_sales FROM public.sales_cache sc
   WHERE sc.location_id = _location_id AND sc.sale_date = v_date
   ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;
  v_goal := public._resolve_goal(_location_id, v_date);
  IF v_date = v_today AND v_sales.id IS NOT NULL THEN
    v_local := v_now AT TIME ZONE v_tz;
    v_pace := public.sales_pace_today(v_sales.hourly_data, v_sales.net_sales, v_sales.pace_adjusted_projection,
                                      v_sales.pace_calculated_at, extract(hour FROM v_local)::int,
                                      extract(minute FROM v_local)::int, v_now);
  END IF;
  IF coalesce(v_pace, 0) > 0 THEN
    v_psales := greatest(v_pace, coalesce(v_sales.net_sales, 0)); v_psrc := 'pace';
  ELSIF coalesce(v_goal, 0) > 0 THEN
    v_psales := v_goal; v_psrc := 'goal';
  END IF;

  -- Smart Close (closers only). Off unless the store is switched on.
  IF NOT v_sched_only AND v_src IN ('punch_clock', 'toast') AND v_date = v_today THEN
    SELECT coalesce(_smart, s.enabled, false), coalesce(_position, s.use_position, false)
      INTO v_smart, v_use_pos
      FROM (SELECT 1) one
      LEFT JOIN public.labor_smart_close_settings s ON s.location_id = _location_id;
    v_smart := coalesce(v_smart, false); v_use_pos := coalesce(v_use_pos, false);
  END IF;
  IF v_smart THEN
    v_close_at := public._labor_close_at(_location_id, v_date, v_tz);
    v_dow := extract(dow FROM v_date)::int;
    v_bandtxt := CASE WHEN coalesce(v_goal, 0) > 0 AND coalesce(v_pace, 0) > 0 THEN public._labor_sales_band(v_pace / v_goal * 100) END;
  END IF;

  WITH sh AS (
    SELECT ss.id, ss.user_id, st.position::text AS position,
           greatest((v_date + ss.start_time) AT TIME ZONE v_tz, v_ws) AS s_start,
           least(((v_date + ss.end_time) + CASE WHEN ss.end_time <= ss.start_time THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE v_tz, v_we) AS s_end
      FROM public.scheduled_shifts ss
      JOIN public.schedules s ON s.id = ss.schedule_id AND s.location_id = _location_id
      LEFT JOIN public.shift_templates st ON st.id = ss.template_id
     WHERE ss.shift_date = v_date AND ss.user_id IS NOT NULL
       AND NOT coalesce(ss.is_time_off, false) AND NOT coalesce(ss.is_phantom, false)
       AND NOT coalesce(ss.is_coverage_only, false)
       AND ss.start_time IS NOT NULL AND ss.end_time IS NOT NULL
  ),
  pr AS (
    SELECT * FROM public._labor_pace_pairs(_location_id, v_date, CASE WHEN v_sched_only THEN NULL ELSE v_src END)
  ),
  mp AS (
    SELECT pr.*, m.id AS sid
      FROM pr LEFT JOIN LATERAL (
        SELECT sh.id FROM sh
         WHERE sh.user_id = pr.user_id
           AND (sh.id = pr.shift_id
                OR ((pr.shift_id IS NULL OR NOT EXISTS (SELECT 1 FROM sh s2 WHERE s2.id = pr.shift_id))
                    AND tstzrange(pr.clock_in, coalesce(pr.clock_out, v_now)) && tstzrange(sh.s_start, sh.s_end)))
         ORDER BY (sh.id = pr.shift_id) DESC NULLS LAST, abs(extract(epoch FROM sh.s_start - pr.clock_in)) LIMIT 1) m ON true
  ),
  se AS (
    SELECT sh.id, sh.user_id, sh.position, sh.s_start, sh.s_end, ev.remaining_sec, ev.state, ev.late_minutes, ev.early_out_minutes,
           agg.on_break, agg.first_in, agg.last_out, ev.break_sec
      FROM sh
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS npairs, bool_or(mp.is_open) AS open_any, bool_or(mp.on_break) AS on_break,
               min(mp.clock_in) AS first_in, max(mp.clock_out) FILTER (WHERE NOT mp.is_open) AS last_out,
               coalesce(sum(mp.taken_unpaid_sec), 0) AS taken
          FROM mp WHERE mp.sid = sh.id) agg
      CROSS JOIN LATERAL public._labor_pace_shift_eval(sh.s_start, sh.s_end, agg.npairs, agg.open_any, agg.first_in,
                                               agg.last_out, v_now, v_src, v_sched_only,
                                               public._labor_pace_break_owed_sec(_location_id, extract(epoch FROM sh.s_end - sh.s_start) / 3600),
                                               agg.taken, coalesce(agg.on_break, false)) ev
  ),
  sm AS (
    SELECT se.*, a.exp_out, a.remaining_sec AS rem2
      FROM se CROSS JOIN LATERAL public._labor_smart_close_adjust(se.state, se.s_end, v_now, se.remaining_sec,
              CASE WHEN v_smart AND public._labor_closer_rule(se.s_end, v_close_at, (SELECT max(x.s_end) FROM sh x)) IS NOT NULL
                  THEN public._labor_close_predict_min(_location_id, se.user_id, v_dow, v_bandtxt,
                                                       CASE WHEN v_use_pos THEN se.position END, NULL, v_use_pos) END) a
  ),
  un AS (
    SELECT mp.user_id, mp.clock_in, mp.on_break, te.e AS t_end, mp.est_end
      FROM mp CROSS JOIN LATERAL (SELECT public._labor_pace_template_end(_location_id, v_date, mp.clock_in, v_tz) AS e) te
     WHERE mp.sid IS NULL AND mp.is_open
  ),
  items AS (
    SELECT sm.user_id, sm.s_start AS sched_start, sm.s_end AS sched_end, sm.first_in AS actual_in, sm.last_out AS actual_out,
           sm.rem2 AS remaining_sec, sm.state, sm.late_minutes, sm.early_out_minutes, coalesce(sm.on_break, false) AS on_break,
           NULL::boolean AS from_template, sm.break_sec, sm.exp_out, sm.rem2 - sm.remaining_sec AS add_sec
      FROM sm
    UNION ALL
    SELECT un.user_id, NULL::timestamptz, least(coalesce(un.t_end, un.est_end), v_we), un.clock_in, NULL::timestamptz,
           greatest(extract(epoch FROM least(coalesce(un.t_end, un.est_end), v_we) - v_now), 0), 'unscheduled', 0, 0,
           un.on_break, un.t_end IS NOT NULL, 0::numeric, NULL::timestamptz, 0::numeric
      FROM un
  ),
  wk AS (
    SELECT u.user_id, u.paid_hours, u.wage FROM public.labor_day_user_totals(_location_id, v_date, true) u
     WHERE v_src = 'punch_clock' AND NOT v_sched_only
    UNION ALL
    SELECT pr.user_id, sum(pr.worked_sec) / 3600, NULL::numeric FROM pr WHERE v_src = 'toast' GROUP BY pr.user_id
  ),
  ppl AS (
    SELECT x.user_id FROM items x UNION SELECT wk.user_id FROM wk
  ),
  per AS (
    SELECT p.user_id,
           coalesce(nullif(pf.nickname, ''), pf.full_name) AS name,
           coalesce(wk.paid_hours, 0) AS worked_h,
           coalesce((SELECT sum(i.remaining_sec) FROM items i WHERE i.user_id = p.user_id), 0) / 3600 AS rem_h,
           CASE WHEN public._salary_covers_user(p.user_id, v_date) THEN 0 ELSE  -- 0144
           coalesce(wk.wage,
             (SELECT wh.hourly_wage FROM public.wage_history wh
               WHERE wh.user_id = p.user_id AND wh.effective_date <= v_date AND wh.hourly_wage IS NOT NULL
               ORDER BY wh.effective_date DESC, wh.created_at DESC, wh.id DESC LIMIT 1),
             pf.hourly_wage) END AS wage,
           (SELECT jsonb_agg(jsonb_build_object(
                     'scheduled_start', i.sched_start, 'scheduled_end', i.sched_end,
                     'actual_in', i.actual_in, 'actual_out', i.actual_out, 'state', i.state,
                     'late_minutes', i.late_minutes, 'early_out_minutes', i.early_out_minutes,
                     'remaining_hours', round(i.remaining_sec / 3600, 2), 'on_break', i.on_break,
                     'end_from_template', i.from_template,
                     'break_deducted_minutes', round(i.break_sec / 60))
                     || CASE WHEN i.exp_out IS NOT NULL THEN jsonb_build_object('expected_out', i.exp_out) ELSE '{}'::jsonb END
                   ORDER BY coalesce(i.sched_start, i.actual_in))
              FROM items i WHERE i.user_id = p.user_id) AS shifts,
           (SELECT i.state FROM items i WHERE i.user_id = p.user_id
             ORDER BY array_position(ARRAY['over_schedule','working','unscheduled','late_not_in','not_started','scheduled','done'], i.state)
             LIMIT 1) AS state,
           coalesce((SELECT bool_or(i.on_break) FROM items i WHERE i.user_id = p.user_id), false) AS on_break
      FROM ppl p
      LEFT JOIN wk ON wk.user_id = p.user_id
      LEFT JOIN public.profiles pf ON pf.id = p.user_id
  )
  SELECT
    coalesce(sum(per.rem_h), 0) AS rem_h,
    coalesce(sum(per.rem_h * per.wage), 0) AS rem_c,
    (count(*) FILTER (WHERE per.wage IS NULL AND (per.worked_h + per.rem_h) > 0))::int AS wage_missing,
    (SELECT count(*) FROM items WHERE state = 'unscheduled')::int AS unscheduled,
    (SELECT count(*) FROM items WHERE state = 'late_not_in')::int AS late_not_in,
    (SELECT count(*) FROM items WHERE state = 'over_schedule')::int AS over_schedule,
    (SELECT count(*) FROM items WHERE on_break)::int AS on_break,
    coalesce((SELECT round(sum(add_sec) / 60) FROM items), 0)::int AS smart_min,
    coalesce((SELECT sum(late_minutes) FROM items), 0)::int AS late_min,
    coalesce((SELECT sum(early_out_minutes) FROM items), 0)::int AS early_min,
    coalesce((SELECT round(sum(break_sec) / 60) FROM items), 0)::int AS break_min,
    coalesce(jsonb_agg(jsonb_build_object(
      'user_id', per.user_id, 'name', per.name, 'state', per.state, 'on_break', per.on_break,
      'worked_hours', round(per.worked_h, 2), 'remaining_hours', round(per.rem_h, 2),
      'wage_missing', per.wage IS NULL, 'shifts', coalesce(per.shifts, '[]'::jsonb))
      ORDER BY per.name) FILTER (WHERE per.user_id IS NOT NULL), '[]'::jsonb) AS people
  INTO t FROM per;

  v_g := public._labor_goals_resolve(_location_id);
  v_d := v_g->'days'->((extract(isodow FROM v_date)::int - 1)::text);
  IF v_d = 'null'::jsonb THEN v_d := NULL; END IF;
  v_target := (coalesce(v_d, v_g->'weekly') #>> '{}')::numeric;

  v_pc := CASE WHEN v_sched_only THEN v_sal ELSE coalesce(v_wc, 0) END + t.rem_c;  -- 0144: v_wc already holds salary
  v_pct := CASE WHEN coalesce(v_psales, 0) > 0 THEN v_pc / v_psales * 100 END;
  v_status := CASE WHEN v_pct IS NULL OR v_target IS NULL THEN NULL
                   WHEN v_pct < v_target - v_band THEN 'ahead'
                   WHEN v_pct > v_target + v_band THEN 'behind'
                   ELSE 'on_track' END;

  RETURN jsonb_build_object(
    'location_id', _location_id, 'business_date', v_date, 'source', v_src, 'timezone', v_tz,
    'mode', v_mode, 'as_of', v_asof, 'computed_at', v_now,
    'worked_hours', CASE WHEN v_sched_only THEN NULL ELSE v_wh END,
    'worked_labor_dollars', CASE WHEN v_sched_only THEN NULL ELSE v_wc END,
    'remaining_scheduled_hours', round(t.rem_h, 2),
    'remaining_labor_dollars', round(t.rem_c, 2),
    'pace_hours', round(CASE WHEN v_sched_only THEN 0 ELSE coalesce(v_wh, 0) END + t.rem_h, 2),
    'pace_labor_dollars', round(v_pc, 2),
    'sales_pace', round(v_psales, 2), 'sales_pace_source', v_psrc,
    'pace_labor_pct', round(v_pct, 2),
    'target_labor_pct', v_target,
    'target_labor_dollars', CASE WHEN v_target IS NOT NULL AND v_psales > 0 THEN round(v_target * v_psales / 100, 2) END,
    'variance_pct', CASE WHEN v_pct IS NOT NULL AND v_target IS NOT NULL THEN round(v_pct - v_target, 2) END,
    'status', v_status,
    'wage_missing_count', t.wage_missing, 'unscheduled_count', t.unscheduled,
    'late_not_in_count', t.late_not_in, 'over_schedule_count', t.over_schedule, 'on_break_count', t.on_break,
    'late_minutes', t.late_min, 'early_out_minutes', t.early_min,
    'break_deducted_minutes', t.break_min, 'on_track_band_pct', v_band,
    'smart_close', v_smart, 'smart_close_minutes', CASE WHEN v_smart THEN t.smart_min ELSE 0 END,
    'people', CASE WHEN v_svc OR v_mgr THEN t.people ELSE '[]'::jsonb END);
END $function$;

CREATE OR REPLACE FUNCTION public._labor_scheduled_labor(_location_id uuid, _date date)
 RETURNS TABLE(dollars numeric, pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_goal numeric; v_sal numeric;  -- 0144 salary
BEGIN
  v_goal := public._resolve_goal(_location_id, _date);
  v_sal := public._salary_labor_for_date(_location_id, _date);  -- 0144 salary: 0 when none
  RETURN QUERY
  WITH sh AS (
    SELECT ss.user_id,
           extract(epoch FROM (( (_date + ss.end_time) + CASE WHEN ss.end_time <= ss.start_time THEN interval '1 day' ELSE interval '0' END)
                               - (_date + ss.start_time))) / 3600 AS gross_h
      FROM public.scheduled_shifts ss
      JOIN public.schedules s ON s.id = ss.schedule_id AND s.location_id = _location_id
     WHERE ss.shift_date = _date AND ss.user_id IS NOT NULL
       AND NOT coalesce(ss.is_time_off, false) AND NOT coalesce(ss.is_phantom, false)
       AND NOT coalesce(ss.is_coverage_only, false)
       AND ss.start_time IS NOT NULL AND ss.end_time IS NOT NULL
  ),
  per AS (
    SELECT sh.user_id,
           greatest(sh.gross_h - public._labor_pace_break_owed_sec(_location_id, sh.gross_h) / 3600, 0) AS paid_h,
           CASE WHEN public._salary_covers_user(sh.user_id, _date) THEN 0 ELSE  -- 0144: salaried shifts cost $0
           coalesce((SELECT wh.hourly_wage FROM public.wage_history wh
              WHERE wh.user_id = sh.user_id AND wh.effective_date <= _date AND wh.hourly_wage IS NOT NULL
              ORDER BY wh.effective_date DESC, wh.created_at DESC, wh.id DESC LIMIT 1),
             pf.hourly_wage) END AS wage
      FROM sh JOIN public.profiles pf ON pf.id = sh.user_id
  )
  SELECT round(coalesce(sum(per.paid_h * per.wage), 0) + v_sal, 2),
         CASE WHEN coalesce(v_goal, 0) > 0 THEN round((coalesce(sum(per.paid_h * per.wage), 0) + v_sal) / v_goal * 100, 2) END
    FROM per;
END $function$;

CREATE OR REPLACE FUNCTION public.fill_labor_pace_scorecard()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record; v_src text; v_cost numeric; v_sales numeric; v_pct numeric; v_n int := 0;
  v_adj numeric;  -- 0144 salary
BEGIN
  FOR r IN SELECT * FROM public.labor_pace_scorecard x
            WHERE x.filled_at IS NULL AND x.business_date < public.business_date(x.location_id)
              AND x.business_date >= current_date - 14 LOOP
    v_src := public.labor_source_for(r.location_id);
    IF v_src = 'punch_clock' THEN
      SELECT t.cost INTO v_cost FROM public.labor_day_totals(r.location_id, r.business_date, false) t;
    ELSE
      SELECT l.labor_cost INTO v_cost FROM public.labor_cache l
       WHERE l.location_id = r.location_id AND l.labor_date = r.business_date AND l.source = v_src;
    END IF;
    v_adj := public._salary_labor_adjustment(r.location_id, r.business_date, false);  -- 0144 salary (0 when none)
    IF v_adj <> 0 THEN v_cost := coalesce(v_cost, 0) + v_adj; END IF;
    SELECT sc.net_sales INTO v_sales FROM public.sales_cache sc
     WHERE sc.location_id = r.location_id AND sc.sale_date = r.business_date ORDER BY sc.fetched_at DESC NULLS LAST LIMIT 1;
    v_pct := CASE WHEN coalesce(v_sales, 0) > 0 AND v_cost IS NOT NULL THEN round(v_cost / v_sales * 100, 2) END;
    UPDATE public.labor_pace_scorecard x SET
      final_sales = v_sales, final_labor_dollars = round(v_cost, 2), actual_pct = v_pct,
      scheduled_miss = round(x.scheduled_pct - v_pct, 2),
      plain_miss = round(x.plain_pct - v_pct, 2), smart_miss = round(x.smart_pct - v_pct, 2),
      pos_miss = round(x.pos_pct - v_pct, 2),
      closers = coalesce((SELECT jsonb_agg(c || jsonb_build_object('actual_out', o.actual_out,
                  'predicted_vs_actual_min', round(extract(epoch FROM o.actual_out - (c->>'expected_out')::timestamptz) / 60)))
                  FROM jsonb_array_elements(x.closers) c
                  LEFT JOIN LATERAL (SELECT o.actual_out FROM public.labor_shift_outcomes o
                     WHERE o.location_id = x.location_id AND o.business_date = x.business_date
                       AND o.user_id = (c->>'user_id')::uuid AND o.scheduled_end = (c->>'scheduled_end')::timestamptz LIMIT 1) o ON true), '[]'::jsonb),
      filled_at = CASE WHEN v_pct IS NOT NULL THEN now() END
     WHERE x.location_id = r.location_id AND x.business_date = r.business_date AND x.checkpoint = r.checkpoint;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $function$;

CREATE OR REPLACE FUNCTION public._schedule_week_labor_check(_schedule_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE sc record; v_rules jsonb; v_pay jsonb; v_hours numeric := 0; v_cost numeric := 0; v_sales numeric;
  v_target numeric; v_pct numeric; v_reason text; v_days jsonb; v_people jsonb; v_any_day boolean;
  v_ot numeric; v_wk numeric; v_sm boolean;
BEGIN
  SELECT * INTO sc FROM schedules WHERE id = _schedule_id;
  IF sc IS NULL THEN RAISE EXCEPTION 'schedule_not_found'; END IF;

  v_sm := auth.uid() IS NOT NULL AND NOT public.has_role_or_higher(auth.uid(), 'manager')
          AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role;

  SELECT to_jsonb(lr) INTO v_rules FROM labor_rules lr WHERE lr.location_id = sc.location_id;
  v_ot := coalesce((v_rules->>'daily_overtime_threshold')::numeric, 0);
  v_wk := nullif((v_rules->>'weekly_overtime_threshold')::numeric, 0);

  v_target := public.labor_goal_pct(sc.location_id, NULL);
  IF v_target IS NULL THEN
    SELECT labor_percentage_target INTO v_target FROM location_settings WHERE location_id = sc.location_id;
  END IF;

  SELECT public.labor_week_pay(coalesce(jsonb_agg(jsonb_build_object(
      'user_id', s.user_id, 'shift_date', s.shift_date, 'start_time', s.start_time, 'end_time', s.end_time,
      'wage', CASE WHEN v_sm THEN public.store_blended_rate(sc.location_id, s.shift_date)
              WHEN public._salary_covers_user(s.user_id, s.shift_date) THEN 0  -- 0144: salaried shifts cost $0
              ELSE coalesce((SELECT wh.hourly_wage FROM wage_history wh
                         WHERE wh.user_id = s.user_id AND wh.effective_date <= s.shift_date
                         ORDER BY wh.effective_date DESC LIMIT 1), pr.hourly_wage, 15) END)), '[]'::jsonb), v_rules)
  INTO v_pay
  FROM scheduled_shifts s LEFT JOIN profiles pr ON pr.id = s.user_id
  WHERE s.schedule_id = _schedule_id AND s.user_id IS NOT NULL
    AND NOT coalesce(s.is_time_off, false) AND NOT coalesce(s.is_phantom, false);

  WITH d AS (
    SELECT g::date AS day, (g::date - sc.week_start_date) AS idx
    FROM generate_series(sc.week_start_date, sc.week_start_date + 6, interval '1 day') g
  ), p AS (
    SELECT DISTINCT ON (c.sale_date) c.sale_date,
      coalesce(nullif(c.override_projection,0), c.living_projection, c.initial_projection, 0) AS proj
    FROM sales_cache c WHERE c.location_id = sc.location_id AND c.sale_date BETWEEN sc.week_start_date AND sc.week_start_date + 6
    ORDER BY c.sale_date, coalesce(nullif(c.override_projection,0), c.living_projection, c.initial_projection, 0) DESC NULLS LAST
  ), dl AS (
    SELECT (x->>'date')::date AS day, (x->>'hours')::numeric AS hrs, (x->>'cost')::numeric AS cost
    FROM jsonb_array_elements(v_pay->'days') x
  ), dd AS (
    SELECT d.day, coalesce(p.proj,0) AS sales,
      coalesce(dl.hrs, 0) AS hrs,
      coalesce(dl.cost, 0) + CASE WHEN v_sm THEN 0 ELSE public._salary_labor_for_date(sc.location_id, d.day) END AS cost,  -- 0144
      coalesce(public.labor_goal_pct(sc.location_id, d.day), v_target) AS target
    FROM d LEFT JOIN p ON p.sale_date = d.day
      
      LEFT JOIN dl ON dl.day = d.day
  ), dp AS (
    SELECT dd.*, CASE WHEN dd.sales > 0 THEN round(dd.cost / dd.sales * 100, 1) END AS pct FROM dd
  )
  SELECT coalesce(sum(hrs), 0), coalesce(sum(cost), 0), sum(sales),
    jsonb_agg(jsonb_build_object('date', day, 'projected_sales', sales, 'target_pct', target,
        'scheduled_hours', round(hrs, 2), 'scheduled_cost', round(cost, 2), 'labor_pct', pct,
        'over_goal', coalesce(pct > target, false)) ORDER BY day),
    coalesce(bool_or(pct > target), false)
  INTO v_hours, v_cost, v_sales, v_days, v_any_day
  FROM dp;

  SELECT coalesce(jsonb_agg(o ORDER BY o->>'name'), '[]'::jsonb) INTO v_people FROM (
    SELECT jsonb_build_object('user_id', pp->>'user_id', 'name', pr.full_name,
      'week_hours', round((pp->>'week_hours')::numeric, 2),
      'over_weekly', coalesce(v_wk IS NOT NULL AND (pp->>'week_hours')::numeric > v_wk, false),
      'weekly_threshold', v_wk,
      'days_over_daily', coalesce((SELECT jsonb_agg(jsonb_build_object('date', dy->>'date', 'hours', round((dy->>'hours')::numeric, 2)) ORDER BY dy->>'date')
          FROM jsonb_array_elements(pp->'days') dy WHERE v_ot > 0 AND (dy->>'hours')::numeric > v_ot), '[]'::jsonb),
      'seventh_day', (SELECT dy->>'date' FROM jsonb_array_elements(pp->'days') dy WHERE (dy->>'seventh_day')::boolean LIMIT 1)) AS o
    FROM jsonb_array_elements(v_pay->'people') pp LEFT JOIN profiles pr ON pr.id = (pp->>'user_id')::uuid
  ) q
  WHERE (o->>'over_weekly')::boolean OR jsonb_array_length(o->'days_over_daily') > 0
     OR o->>'seventh_day' IS NOT NULL;

  IF v_sales IS NOT NULL AND v_sales > 0 THEN v_pct := round(v_cost / v_sales * 100, 1); END IF;
  IF v_target IS NULL THEN v_reason := 'no_target';
  ELSIF v_sales IS NULL THEN v_reason := 'no_projection';
  ELSIF v_sales <= 0 THEN v_reason := 'zero_sales';
  ELSIF v_pct > v_target THEN v_reason := 'over_goal';
  ELSIF v_any_day THEN v_reason := 'day_over_goal';
  END IF;

  RETURN jsonb_build_object('scheduled_hours', round(v_hours, 2), 'scheduled_cost', round(v_cost, 2),
    'projected_sales', round(v_sales, 2), 'labor_pct', v_pct, 'target_pct', v_target,
    'misses_goal', v_reason IS NOT NULL, 'reason', v_reason,
    'week_over_goal', coalesce(v_pct > v_target, false),
    'days', coalesce(v_days, '[]'::jsonb), 'people', v_people);
END $function$;

-- 9) payroll_hours (Option A, Jordan 2026-12-12). Live body (fixture src/lib/__fixtures__/payroll_hours_pre0144.sql)
-- + only the lines marked 0144: (a) the one fallback wage call get_current_wage(u.uid, _end) -> _wage_for_labor(u.uid, _end)
-- (same math, no ladder, so every hour / OT / DT / PTO / weeks number is identical); (b) the returned wage column is
-- NULL for a person the caller may not see (super admin / org admin: everyone). wage_missing keeps its real meaning.
-- Access checks unchanged. CREATE OR REPLACE keeps grants; VOLATILE as live (20260928053055).
CREATE OR REPLACE FUNCTION public.payroll_hours(_location_id uuid, _start date, _end date)
RETURNS TABLE(user_id uuid, full_name text, wage numeric, wage_missing boolean, regular_hours numeric,
  ot_hours numeric, dt_hours numeric, pto_hours numeric, total_paid_hours numeric, open_shift_count integer, weeks jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_uid uuid := auth.uid(); v_org uuid; r record; v_rules jsonb; wsdow int;
  v_ws date; v_we date; u record; cls jsonb;
  v_full boolean;  -- 0144
BEGIN
  SELECT organization_id INTO v_org FROM locations WHERE id = _location_id;
  IF v_uid IS NULL OR _location_id IS NULL OR NOT (
       public.has_role(v_uid, 'super_admin')
    OR (v_org IS NOT NULL AND public.is_org_admin(v_uid, v_org))
    OR (public.has_role_or_higher(v_uid, 'manager') AND public.has_location_access(v_uid, _location_id))) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  -- 0144 Rate shown in full to super admins / org admins (the top of the wage ladder); everyone else per the ladder.
  v_full := public.has_role(v_uid, 'super_admin') OR (v_org IS NOT NULL AND public.is_org_admin(v_uid, v_org))  -- 0144
            OR coalesce(public._wage_ladder_rank_of(v_uid), 0) >= 5;                                          -- 0144
  IF _start IS NULL OR _end IS NULL OR _end < _start OR (_end - _start) > 31 THEN
    RAISE EXCEPTION 'invalid input' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM labor_rules WHERE location_id = _location_id LIMIT 1;
  wsdow := COALESCE(r.workweek_start_dow, 1);
  v_rules := jsonb_build_object('d_ot', r.daily_overtime_threshold, 'd_dt', r.daily_double_time_threshold,
    'w_ot', COALESCE(r.weekly_overtime_threshold, 40), 'seventh', COALESCE(r.seventh_day_rule,false),
    'max_wage', r.daily_ot_max_wage, 'window', COALESCE(r.daily_ot_window,'business_day'), 'wsdow', wsdow);
  v_ws := _start - ((extract(dow from _start)::int - wsdow + 7) % 7);
  v_we := _end + (6 - ((extract(dow from _end)::int - wsdow + 7) % 7));

  CREATE TEMP TABLE IF NOT EXISTS _ph_shifts ON COMMIT DROP AS
    SELECT * FROM public.labor_shifts(_location_id, v_ws, v_we) WITH NO DATA;
  TRUNCATE _ph_shifts;
  INSERT INTO _ph_shifts SELECT * FROM public.labor_shifts(_location_id, v_ws, v_we);

  CREATE TEMP TABLE IF NOT EXISTS _ph_pto(user_id uuid PRIMARY KEY, h numeric) ON COMMIT DROP;
  TRUNCATE _ph_pto;
  INSERT INTO _ph_pto SELECT a.user_id, sum(COALESCE(a.hours_requested,0)) FROM availability_requests a
    WHERE a.location_id = _location_id AND a.status = 'approved' AND a.request_type IN ('paid','vacation','sick')
      AND a.start_date BETWEEN _start AND _end GROUP BY a.user_id;

  FOR u IN
    SELECT ids.uid,
      (SELECT s.wage FROM _ph_shifts s WHERE s.user_id = ids.uid AND COALESCE(s.wage,0) > 0 ORDER BY s.business_date DESC, s.clock_in DESC LIMIT 1) sw
    FROM (SELECT s.user_id uid FROM _ph_shifts s WHERE s.business_date BETWEEN _start AND _end
          UNION SELECT p.user_id FROM _ph_pto p) ids
  LOOP
    wage := COALESCE(u.sw, NULLIF(public._wage_for_labor(u.uid, _end), 0));
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', s.business_date, 'ci', s.clock_in,
             'co', COALESCE(s.clock_out, s.estimated_end), 'h', s.paid_hours)), '[]'::jsonb)
      INTO cls FROM _ph_shifts s WHERE s.user_id = u.uid AND NOT COALESCE(s.resolved_zero,false);
    cls := public._payroll_classify(cls, v_rules, wage);
    user_id := u.uid;
    SELECT p.full_name INTO full_name FROM profiles p WHERE p.id = u.uid;
    wage_missing := wage IS NULL;
    SELECT COALESCE(sum((x->>'reg')::numeric),0), COALESCE(sum((x->>'ot')::numeric),0),
           COALESCE(sum((x->>'dt')::numeric),0), COALESCE(sum((x->>'hours')::numeric),0)
      INTO regular_hours, ot_hours, dt_hours, total_paid_hours
      FROM jsonb_array_elements(cls) x WHERE (x->>'d')::date BETWEEN _start AND _end;
    pto_hours := COALESCE((SELECT h FROM _ph_pto p WHERE p.user_id = u.uid), 0);
    open_shift_count := (SELECT count(*) FROM _ph_shifts s WHERE s.user_id = u.uid
      AND s.business_date BETWEEN _start AND _end AND s.missing_clock_out AND NOT COALESCE(s.resolved_zero,false))::int;
    SELECT COALESCE(jsonb_agg(w ORDER BY w->>'week_start'), '[]'::jsonb) INTO weeks FROM (
      SELECT jsonb_build_object('week_start', x->>'week_start', 'days_worked', count(*),
        'total', sum((x->>'hours')::numeric), 'reg', sum((x->>'reg')::numeric), 'ot', sum((x->>'ot')::numeric),
        'dt', sum((x->>'dt')::numeric),
        'in_period_hours', sum((x->>'hours')::numeric) FILTER (WHERE (x->>'d')::date BETWEEN _start AND _end)) w
      FROM jsonb_array_elements(cls) x GROUP BY x->>'week_start') q;
    -- 0144 display only: hours, OT/DT split (classified above with the real wage) and wage_missing stay real.
    IF NOT v_full AND NOT public._can_view_employee_wage(v_uid, u.uid, _location_id) THEN wage := NULL; END IF;  -- 0144
    RETURN NEXT;
  END LOOP;
END $$;
