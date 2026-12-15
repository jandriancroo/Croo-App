-- 0152_one_role_per_user_enforce  (Ryan, Dec 14, 2026 — one role per person, part 3 of 3)
-- Needs 0151 applied. DEPLOY user-service + utility-service FIRST (their old upsert would be refused by the index).
-- Idempotent.
--   1. handle_new_user_role (signup trigger on auth.users): seeds the person's ONE role.
--      = auth.users.raw_app_meta_data->>'invite_role' when it is an invitable role (user-service sets it after its
--        own role-ceiling check; app_metadata is service-role only, users can't set it; super_admin / brand_admin /
--        fbc are never taken from it), else team_member (unchanged for every other signup).
--      ON CONFLICT DO NOTHING so it can never add a second row. Punch clock device users still get no role.
--   2. Refuse to continue (clear error) if anyone still has 2+ rows, then add the UNIQUE index user_roles(user_id):
--      the database itself now guarantees one role per person. The old UNIQUE(user_id, role) stays.

CREATE OR REPLACE FUNCTION public.handle_new_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := NEW.raw_app_meta_data->>'invite_role';
BEGIN
  -- Skip paired punch clock device users; they must have no role in the app.
  IF COALESCE((NEW.raw_user_meta_data->>'is_punch_device')::boolean, false) THEN
    RETURN NEW;
  END IF;

  IF v_role IS NULL OR v_role NOT IN ('team_member', 'shift_manager_in_training', 'scheduling_manager', 'shift_manager', 'manager', 'admin', 'org_admin') THEN
    v_role := 'team_member';
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role::app_role)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$function$;

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM (SELECT user_id FROM public.user_roles GROUP BY user_id HAVING count(*) > 1) x;
  IF n > 0 THEN
    RAISE EXCEPTION '0152: % people still have more than one role row. Run 0151_one_role_per_user_cleanup first.', n;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_one_role_per_user ON public.user_roles (user_id);
