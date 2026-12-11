-- 0142 Part 1: per-store meal break rule for payroll, behind a per-store start date.
-- Approved by Jordan 2026-12-10 (payroll plan Part 1). Written by Ryan (Grok Bot). Design: PLAN_v6_REMAINING.md section 1.
--
-- Rule (only for a store that has labor_rules.meal_rule_pay_from set, and only for business days on/after it):
--   * a break at least "meal break length" long (labor_rules.meal_break_duration; blank = 30 min) is a meal break;
--   * "Meal break is paid" (labor_rules.meal_break_paid) OFF -> the meal break comes off paid time,
--                                                       ON  -> it stays paid;
--   * shorter breaks stay paid (same as today).
-- Every other store/day keeps EXACTLY today's math: breaks >= unpaid_break_min_minutes (30 everywhere) are unpaid.
--
-- What this adds / changes:
--   * labor_rules.meal_rule_pay_from date NULL  (NULL = off = today's behavior; one column is the flag AND the date)
--   * _labor_pair_shifts gets a 5th arg _meal_rule_override boolean DEFAULT NULL (read-only dry runs only).
--     The 4-arg version is dropped in the same transaction; every caller passes 3-4 positional args, so
--     labor_shifts / payroll_hours / export / flags / pace / close checks all keep working and all follow it.
--     EXECUTE stays exactly as live: service_role (+ the Lovable SQL runner) only, nothing for anon/authenticated.
--     Body = the live definition (read 2026-12-10) with only the meal-rule lines changed. When the rule is
--     off the result is identical (PGlite test compares old vs new on the same punches).
--   * trg_labor_rules_meal_rule_guard (BEFORE INSERT/UPDATE on labor_rules):
--       - only a super admin, the service role, or a migration can set/change meal_rule_pay_from
--         (managers saving Labor Rules can't switch pay math);
--       - the date can't be before 2026-09-26 (labor_new_rule_start) and can't be before the store's
--         business day today, so turning it on never re-prices past days. (A Sandbox dry run may set
--         app.allow_past_meal_rule_pay_from = 'on' for its own transaction.)
--       - while it is set: meal length must be >= 20 min and longer than the rest-break length,
--         so a 10-minute rest break can never become unpaid.
--   * trg_labor_rules_cache also refreshes cached labor when meal_rule_pay_from changes, or when meal length /
--     meal paid change while the rule is on (from the start date). Its existing conditions are unchanged.
--
-- What it does NOT change: punches, the punch clock, time_punches triggers, wages, tips, PTO, any store's
-- settings. Nothing turns on until someone sets a store's date. Zero shifts change when this is applied.
--
-- Idempotent: safe to run twice. Undo: SHARED_WORKSPACE/undo/0142_meal_rule_pay_from.down.sql

ALTER TABLE public.labor_rules ADD COLUMN IF NOT EXISTS meal_rule_pay_from date NULL;
COMMENT ON COLUMN public.labor_rules.meal_rule_pay_from IS
  'Part 1 (0142): first business day payroll follows this store''s meal break length + "Meal break is paid". NULL = off (breaks of unpaid_break_min_minutes+ are unpaid, the old rule).';

CREATE OR REPLACE FUNCTION public._labor_rules_meal_rule_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_role text := coalesce(auth.role(), '');
  v_changed boolean;
  v_len numeric;
BEGIN
  v_changed := (TG_OP = 'INSERT' AND NEW.meal_rule_pay_from IS NOT NULL)
            OR (TG_OP = 'UPDATE' AND NEW.meal_rule_pay_from IS DISTINCT FROM OLD.meal_rule_pay_from);
  IF NOT v_changed AND NEW.meal_rule_pay_from IS NULL THEN
    RETURN NEW;  -- every store today: nothing to check
  END IF;

  IF v_changed THEN
    IF v_role IN ('authenticated', 'anon') AND NOT coalesce(public.is_super_admin(auth.uid()), false) THEN
      RAISE EXCEPTION 'only a super admin can change when payroll starts following the meal break settings'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.meal_rule_pay_from IS NOT NULL THEN
      IF NEW.meal_rule_pay_from < public.labor_new_rule_start() THEN
        RAISE EXCEPTION 'meal_rule_pay_from must be on or after %', public.labor_new_rule_start() USING ERRCODE = '22023';
      END IF;
      IF NEW.meal_rule_pay_from < public.business_date(NEW.location_id, now())
         AND coalesce(current_setting('app.allow_past_meal_rule_pay_from', true), '') <> 'on' THEN
        RAISE EXCEPTION 'meal_rule_pay_from must be today or later (store time) so past days are not re-priced'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF NEW.meal_rule_pay_from IS NOT NULL THEN
    v_len := coalesce(NEW.meal_break_duration, 30);
    IF v_len < 20 THEN
      RAISE EXCEPTION 'meal break length must be at least 20 minutes while payroll follows it' USING ERRCODE = '22023';
    END IF;
    IF NEW.rest_break_duration IS NOT NULL AND v_len <= NEW.rest_break_duration THEN
      RAISE EXCEPTION 'meal break length must be longer than the rest break length while payroll follows it'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public._labor_rules_meal_rule_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_labor_rules_meal_rule_guard ON public.labor_rules;
CREATE TRIGGER trg_labor_rules_meal_rule_guard
  BEFORE INSERT OR UPDATE ON public.labor_rules
  FOR EACH ROW EXECUTE FUNCTION public._labor_rules_meal_rule_guard();

-- Replace the 4-arg pairing function with the 5-arg one (same name, same output columns).
DROP FUNCTION IF EXISTS public._labor_pair_shifts(uuid, date, boolean, boolean);
CREATE OR REPLACE FUNCTION public._labor_pair_shifts(_location_id uuid, _date date, _live boolean, _new_rule boolean DEFAULT NULL::boolean, _meal_rule_override boolean DEFAULT NULL::boolean)
 RETURNS TABLE(user_id uuid, business_date date, clock_in_punch_id uuid, clock_in timestamp with time zone, clock_out timestamp with time zone, worked_sec numeric, unpaid_sec numeric, paid_break_sec numeric, open_shift_live boolean, missing_clock_out boolean, unclosed_break_count integer, clock_out_punch_id uuid, estimated_end timestamp with time zone, estimated boolean, max_unpaid_break_sec numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_now timestamptz := now();
  v_new boolean;
  v_n interval;
  v_dup interval;
  v_ws timestamptz;
  v_we timestamptz;
  v_today date;
  v_uid uuid;
  r record;
  v_ss timestamptz;
  v_sid uuid;
  v_sd date;
  v_bs timestamptz;
  v_ign_out_at timestamptz;
  v_ign_bend_at timestamptz;
  v_unpaid interval;
  v_paidb interval;
  v_maxu interval;
  v_unc int;
  v_len interval;
  v_prev_id uuid;
  v_last_id uuid;
  v_est timestamptz;
  v_zero boolean;
  v_n_legacy interval;        -- 0142: the old cutoff, kept for the pre-9/26 open-shift path
  v_meal_len numeric;         -- 0142: labor_rules.meal_break_duration
  v_meal_paid_cfg boolean;    -- 0142: labor_rules.meal_break_paid
  v_pay_from date;            -- 0142: labor_rules.meal_rule_pay_from (NULL = off)
  v_rule_on boolean;          -- 0142: does this day follow the store's meal settings?
  v_meal_paid boolean := false;
BEGIN
  IF _location_id IS NULL OR _date IS NULL
     OR public.labor_source_for(_location_id) IS DISTINCT FROM 'punch_clock' THEN
    RETURN;
  END IF;
  v_new := coalesce(_new_rule, _date >= public.labor_new_rule_start());

  SELECT make_interval(mins => coalesce(lr.unpaid_break_min_minutes, 30)),
         make_interval(mins => coalesce(lr.duplicate_tap_minutes, 5)),
         lr.meal_break_duration, lr.meal_break_paid, lr.meal_rule_pay_from
    INTO v_n, v_dup, v_meal_len, v_meal_paid_cfg, v_pay_from
    FROM public.labor_rules lr WHERE lr.location_id = _location_id ORDER BY lr.created_at LIMIT 1;
  v_n := coalesce(v_n, interval '30 minutes');
  v_dup := coalesce(v_dup, interval '5 minutes');
  v_n_legacy := v_n;
  -- 0142 Part 1: per-store meal break rule, OFF unless the store has a start date and this
  -- business day is on/after it (or a dry run forces it with _meal_rule_override).
  -- Off = exactly the old math: breaks >= unpaid_break_min_minutes (30) are unpaid.
  -- On  = breaks >= meal_break_duration (blank = 30) are meal breaks; they come off paid time
  --       unless "Meal break is paid" is on, then they stay paid. Shorter breaks stay paid.
  v_rule_on := coalesce(_meal_rule_override, v_pay_from IS NOT NULL AND _date >= v_pay_from);
  IF v_rule_on THEN
    v_n := make_interval(secs => coalesce(v_meal_len, 30) * 60);
    v_meal_paid := coalesce(v_meal_paid_cfg, false);
  END IF;
  SELECT w.start_at, w.end_at INTO v_ws, v_we FROM public.business_day_window(_location_id, _date) w;
  v_today := public.business_date(_location_id, v_now);

  FOR v_uid IN
    SELECT DISTINCT tp.user_id
      FROM public.time_punches tp
     WHERE tp.location_id = _location_id
       AND tp.user_id IS NOT NULL
       AND tp.punch_time >= v_ws - interval '24 hours'
       AND tp.punch_time <  v_we + interval '24 hours'
  LOOP
    v_ss := NULL; v_sid := NULL; v_sd := NULL; v_bs := NULL;
    v_ign_out_at := NULL; v_ign_bend_at := NULL; v_prev_id := NULL;
    v_unpaid := interval '0'; v_paidb := interval '0'; v_maxu := interval '0'; v_unc := 0;

    FOR r IN
      SELECT d.punch_type, d.punch_time, d.id
        FROM (
          SELECT DISTINCT ON (tp.punch_time, tp.punch_type) tp.punch_type, tp.punch_time, tp.id
            FROM public.time_punches tp
           WHERE tp.location_id = _location_id
             AND tp.user_id = v_uid
             AND tp.punch_time >= v_ws - interval '24 hours'
             AND tp.punch_time <  v_we + interval '24 hours'
             AND tp.punch_type IN ('clock_in', 'clock_out', 'break_start', 'break_end')
           ORDER BY tp.punch_time, tp.punch_type, tp.id
        ) d
       ORDER BY d.punch_time,
                CASE d.punch_type
                  WHEN 'break_end'   THEN 0
                  WHEN 'clock_out'   THEN 1
                  WHEN 'clock_in'    THEN 2
                  WHEN 'break_start' THEN 3
                END,
                d.id
    LOOP
      v_last_id := v_prev_id;
      v_prev_id := r.id;

      IF r.punch_type = 'clock_in' THEN
        IF v_ss IS NULL THEN
          IF v_ign_out_at IS NOT DISTINCT FROM r.punch_time THEN
            CONTINUE;
          END IF;
          v_ss := r.punch_time; v_sid := r.id;
          v_sd := public.business_date(_location_id, r.punch_time);
          v_bs := NULL; v_unpaid := interval '0'; v_paidb := interval '0'; v_maxu := interval '0'; v_unc := 0;
        ELSIF v_new THEN
          IF v_bs IS NOT NULL THEN
            v_len := r.punch_time - v_bs;
            IF v_len >= v_n AND NOT v_meal_paid THEN v_unpaid := v_unpaid + v_len; v_maxu := greatest(v_maxu, v_len); ELSIF v_len >= v_n THEN v_paidb := v_paidb + v_len; v_maxu := greatest(v_maxu, v_len); ELSE v_paidb := v_paidb + v_len; END IF;
            v_unc := v_unc + 1;
            v_bs := NULL;
          ELSIF v_last_id IS NOT DISTINCT FROM v_sid AND r.punch_time - v_ss <= v_dup THEN
            -- A4: double tap. Shift counts from the first tap.
            CONTINUE;
          ELSE
            -- Forgotten clock-out: earlier shift gets its estimated end, flagged.
            IF v_sd = _date THEN
              v_zero := EXISTS (SELECT 1 FROM public.labor_shift_resolutions lsr
                                 WHERE lsr.clock_in_punch_id = v_sid AND lsr.resolution = 'zero');
              v_est := CASE WHEN v_zero THEN NULL ELSE public.labor_estimated_end(v_sid) END;
              user_id := v_uid; business_date := v_sd; clock_in_punch_id := v_sid;
              clock_in := v_ss; clock_out := NULL; clock_out_punch_id := NULL;
              IF v_zero OR v_est IS NULL OR v_est <= v_ss THEN
                worked_sec := 0; unpaid_sec := 0; paid_break_sec := 0; max_unpaid_break_sec := 0;
              ELSE
                worked_sec := extract(epoch FROM (v_est - v_ss));
                unpaid_sec := least(extract(epoch FROM v_unpaid), extract(epoch FROM (v_est - v_ss)));
                paid_break_sec := extract(epoch FROM v_paidb);
                max_unpaid_break_sec := extract(epoch FROM v_maxu);
              END IF;
              estimated_end := v_est; estimated := NOT v_zero;
              open_shift_live := false; missing_clock_out := NOT v_zero; unclosed_break_count := v_unc;
              RETURN NEXT;
            END IF;
            v_ss := r.punch_time; v_sid := r.id;
            v_sd := public.business_date(_location_id, r.punch_time);
            v_bs := NULL; v_unpaid := interval '0'; v_paidb := interval '0'; v_maxu := interval '0'; v_unc := 0;
          END IF;
        END IF;

      ELSIF r.punch_type = 'clock_out' THEN
        IF v_ss IS NULL THEN
          v_ign_out_at := r.punch_time;
          CONTINUE;
        END IF;
        IF v_bs IS NOT NULL THEN
          v_unc := v_unc + 1;
          v_len := r.punch_time - v_bs;
          IF v_len >= v_n AND NOT v_meal_paid THEN v_unpaid := v_unpaid + v_len; v_maxu := greatest(v_maxu, v_len); ELSIF v_len >= v_n THEN v_paidb := v_paidb + v_len; v_maxu := greatest(v_maxu, v_len); ELSE v_paidb := v_paidb + v_len; END IF;
        END IF;
        IF v_sd = _date THEN
          user_id := v_uid; business_date := v_sd; clock_in_punch_id := v_sid;
          clock_in := v_ss; clock_out := r.punch_time; clock_out_punch_id := r.id;
          worked_sec := extract(epoch FROM (r.punch_time - v_ss));
          unpaid_sec := extract(epoch FROM v_unpaid);
          paid_break_sec := extract(epoch FROM v_paidb);
          max_unpaid_break_sec := extract(epoch FROM v_maxu);
          estimated_end := NULL; estimated := false;
          open_shift_live := false; missing_clock_out := false; unclosed_break_count := v_unc;
          RETURN NEXT;
        END IF;
        v_ss := NULL; v_sid := NULL; v_sd := NULL; v_bs := NULL;
        v_unpaid := interval '0'; v_paidb := interval '0'; v_maxu := interval '0'; v_unc := 0;

      ELSIF r.punch_type = 'break_start' THEN
        IF v_ss IS NOT NULL AND v_bs IS NULL THEN
          IF v_ign_bend_at IS NOT DISTINCT FROM r.punch_time THEN
            CONTINUE;
          END IF;
          v_bs := r.punch_time;
        END IF;

      ELSIF r.punch_type = 'break_end' THEN
        IF v_bs IS NULL THEN
          v_ign_bend_at := r.punch_time;
          CONTINUE;
        END IF;
        v_len := r.punch_time - v_bs;
        IF v_len >= v_n AND NOT v_meal_paid THEN v_unpaid := v_unpaid + v_len; v_maxu := greatest(v_maxu, v_len); ELSIF v_len >= v_n THEN v_paidb := v_paidb + v_len; v_maxu := greatest(v_maxu, v_len); ELSE v_paidb := v_paidb + v_len; END IF;
        v_bs := NULL;
      END IF;
    END LOOP;

    -- Shift still open at the end of the punches.
    IF v_ss IS NOT NULL AND v_sd = _date THEN
      user_id := v_uid; business_date := v_sd; clock_in_punch_id := v_sid; clock_in := v_ss;
      clock_out := NULL; clock_out_punch_id := NULL;
      IF NOT v_new THEN
        -- Pre-cutoff: unchanged 2A behaviour.
        IF _live AND _date = v_today AND v_now > v_ss THEN
          IF v_bs IS NOT NULL THEN
            v_len := v_now - v_bs;
            IF v_len >= v_n_legacy THEN v_unpaid := v_unpaid + v_len; ELSE v_paidb := v_paidb + v_len; END IF;
          END IF;
          worked_sec := extract(epoch FROM (v_now - v_ss));
          unpaid_sec := extract(epoch FROM v_unpaid);
          paid_break_sec := extract(epoch FROM v_paidb);
          open_shift_live := true; missing_clock_out := false;
        ELSE
          worked_sec := 0;
          unpaid_sec := extract(epoch FROM v_unpaid);
          paid_break_sec := 0;
          open_shift_live := false; missing_clock_out := true;
        END IF;
        estimated_end := NULL; estimated := false; max_unpaid_break_sec := extract(epoch FROM v_maxu);
        unclosed_break_count := v_unc;
      ELSE
        v_zero := EXISTS (SELECT 1 FROM public.labor_shift_resolutions lsr
                           WHERE lsr.clock_in_punch_id = v_sid AND lsr.resolution = 'zero');
        v_est := CASE WHEN v_zero THEN NULL ELSE public.labor_estimated_end(v_sid) END;
        IF v_zero THEN
          worked_sec := 0; unpaid_sec := 0; paid_break_sec := 0; max_unpaid_break_sec := 0;
          estimated_end := NULL; estimated := false;
          open_shift_live := false; missing_clock_out := false;
        ELSIF _live AND v_now > v_ss AND v_est IS NOT NULL AND v_est >= v_now THEN
          -- Still inside its cap: counts live to now, even past the business-day cutoff.
          IF v_bs IS NOT NULL THEN
            v_len := v_now - v_bs;
            IF v_len >= v_n AND NOT v_meal_paid THEN v_unpaid := v_unpaid + v_len; v_maxu := greatest(v_maxu, v_len); ELSIF v_len >= v_n THEN v_paidb := v_paidb + v_len; v_maxu := greatest(v_maxu, v_len); ELSE v_paidb := v_paidb + v_len; END IF;
          END IF;
          worked_sec := extract(epoch FROM (v_now - v_ss));
          unpaid_sec := extract(epoch FROM v_unpaid);
          paid_break_sec := extract(epoch FROM v_paidb);
          max_unpaid_break_sec := extract(epoch FROM v_maxu);
          estimated_end := NULL; estimated := false;
          open_shift_live := true; missing_clock_out := false;
        ELSE
          IF v_est IS NULL OR v_est <= v_ss THEN
            worked_sec := 0; unpaid_sec := 0; paid_break_sec := 0;
          ELSE
            IF v_bs IS NOT NULL AND v_est > v_bs THEN
              v_len := v_est - v_bs;
              IF v_len >= v_n AND NOT v_meal_paid THEN v_unpaid := v_unpaid + v_len; v_maxu := greatest(v_maxu, v_len); ELSIF v_len >= v_n THEN v_paidb := v_paidb + v_len; v_maxu := greatest(v_maxu, v_len); ELSE v_paidb := v_paidb + v_len; END IF;
            END IF;
            worked_sec := extract(epoch FROM (v_est - v_ss));
            unpaid_sec := least(extract(epoch FROM v_unpaid), extract(epoch FROM (v_est - v_ss)));
            paid_break_sec := extract(epoch FROM v_paidb);
          END IF;
          max_unpaid_break_sec := extract(epoch FROM v_maxu);
          estimated_end := v_est; estimated := true;
          open_shift_live := false; missing_clock_out := true;
        END IF;
        unclosed_break_count := v_unc;
      END IF;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public._labor_pair_shifts(uuid, date, boolean, boolean, boolean) FROM PUBLIC;
DO $acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public._labor_pair_shifts(uuid, date, boolean, boolean, boolean) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public._labor_pair_shifts(uuid, date, boolean, boolean, boolean) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public._labor_pair_shifts(uuid, date, boolean, boolean, boolean) TO service_role';
  END IF;
  -- Live also grants the Lovable SQL runner role; keep that exactly as before.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sandbox_exec_lmodeiyrpwvgyqcvjkjr') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public._labor_pair_shifts(uuid, date, boolean, boolean, boolean) TO sandbox_exec_lmodeiyrpwvgyqcvjkjr';
  END IF;
END
$acl$;

CREATE OR REPLACE FUNCTION public.trg_labor_rules_cache()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.unpaid_break_min_minutes IS DISTINCT FROM OLD.unpaid_break_min_minutes
     OR NEW.max_open_shift_hours IS DISTINCT FROM OLD.max_open_shift_hours
     OR NEW.duplicate_tap_minutes IS DISTINCT FROM OLD.duplicate_tap_minutes
     OR NEW.auto_clock_out_after_close_min IS DISTINCT FROM OLD.auto_clock_out_after_close_min THEN
    PERFORM public._labor_cache_refresh_from(NEW.location_id, NULL);
  ELSIF NEW.meal_rule_pay_from IS DISTINCT FROM OLD.meal_rule_pay_from THEN
    -- 0142: rule switched on, off or moved: refresh from the earlier of the two dates.
    PERFORM public._labor_cache_refresh_from(NEW.location_id,
      least(coalesce(OLD.meal_rule_pay_from, NEW.meal_rule_pay_from), coalesce(NEW.meal_rule_pay_from, OLD.meal_rule_pay_from)));
  ELSIF NEW.meal_rule_pay_from IS NOT NULL
     AND (NEW.meal_break_duration IS DISTINCT FROM OLD.meal_break_duration
          OR NEW.meal_break_paid IS DISTINCT FROM OLD.meal_break_paid) THEN
    -- 0142: meal settings changed while payroll follows them.
    PERFORM public._labor_cache_refresh_from(NEW.location_id, NEW.meal_rule_pay_from);
  END IF;
  RETURN NEW;
END;
$function$;
