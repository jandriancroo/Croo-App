-- UNDO 0152_one_role_per_user_enforce: drop the one-role index and restore the Dec 14, 2026 signup trigger function.
DROP INDEX IF EXISTS public.user_roles_one_role_per_user;

CREATE OR REPLACE FUNCTION public.handle_new_user_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Skip paired punch clock device users; they must have no role in the app.
  IF COALESCE((NEW.raw_user_meta_data->>'is_punch_device')::boolean, false) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'team_member'::app_role);
  RETURN NEW;
END;
$function$;
