-- Profile gender (optional). Jordan, 2026-12-09: optional dropdown Male / Female / Prefer not to say
-- in the "Edit name" dialog of the employee profile. Saved values: 'male', 'female',
-- 'prefer_not_to_say', or NULL when unset.
--
-- Sensitive personal info. Unlike nickname, gender is NOT readable by coworkers:
--   * no SELECT grant on profiles.gender for anon/authenticated (profiles SELECT is column-level
--     since 2026-07-31 / 2026-09-26; a new column gets no client read unless granted),
--   * client roles cannot write it directly either (guard trigger), because authenticated has
--     table-level INSERT/UPDATE on profiles and a column revoke cannot block writes,
--   * read/write only through two role-checked RPCs: get_profile_gender / set_profile_gender.
--     Allowed: the person themself, or a manager-or-higher (has_role_or_higher 'manager') who
--     shares one of the person's stores (has_location_access, location-scoped), or a super admin.
--
-- Adds a new nullable column only. No existing column, policy, trigger or function is changed.
-- NOT APPLIED to the live database by this commit.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS gender text NULL;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_gender_chk;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_gender_chk
  CHECK (gender IS NULL OR gender IN ('male', 'female', 'prefer_not_to_say'));

COMMENT ON COLUMN public.profiles.gender IS
  'Optional, self-reported. male | female | prefer_not_to_say | NULL. Sensitive: client roles read/write only via get_profile_gender / set_profile_gender.';

-- Reads: make sure client roles cannot select the column (idempotent).
REVOKE SELECT (gender) ON public.profiles FROM anon, authenticated;

-- Direct client writes are refused; the RPCs below run as owner and pass.
CREATE OR REPLACE FUNCTION public.guard_profile_gender_direct_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.gender IS NOT NULL THEN
        RAISE EXCEPTION 'permission denied: set gender through set_profile_gender' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.gender IS DISTINCT FROM OLD.gender THEN
      RAISE EXCEPTION 'permission denied: set gender through set_profile_gender' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_profile_gender_direct_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_gender ON public.profiles;
CREATE TRIGGER trg_guard_profile_gender
  BEFORE INSERT OR UPDATE OF gender ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_gender_direct_write();

-- Who may read/write a person's gender: self, super admin, or manager-or-higher at one of the
-- person's stores. Internal helper.
CREATE OR REPLACE FUNCTION public._can_access_profile_gender(_caller uuid, _target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _caller IS NOT NULL AND _target IS NOT NULL AND (
    _caller = _target
    OR public.is_super_admin(_caller)
    OR (
      public.has_role_or_higher(_caller, 'manager')
      AND EXISTS (
        SELECT 1 FROM public.user_locations ul
        WHERE ul.user_id = _target
          AND public.has_location_access(_caller, ul.location_id)
      )
    )
  );
$$;
REVOKE ALL ON FUNCTION public._can_access_profile_gender(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_profile_gender(_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_gender text;
BEGIN
  IF NOT public._can_access_profile_gender(auth.uid(), _user_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT p.gender INTO v_gender FROM public.profiles p WHERE p.id = _user_id;
  RETURN v_gender;
END $$;
REVOKE ALL ON FUNCTION public.get_profile_gender(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_profile_gender(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_profile_gender(_user_id uuid, _gender text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public._can_access_profile_gender(auth.uid(), _user_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF _gender IS NOT NULL AND _gender NOT IN ('male', 'female', 'prefer_not_to_say') THEN
    RAISE EXCEPTION 'invalid gender' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET gender = _gender WHERE id = _user_id;
  RETURN _gender;
END $$;
REVOKE ALL ON FUNCTION public.set_profile_gender(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_profile_gender(uuid, text) TO authenticated, service_role;

-- ROLLBACK (separate, saved only):
--   DROP TRIGGER IF EXISTS trg_guard_profile_gender ON public.profiles;
--   DROP FUNCTION IF EXISTS public.get_profile_gender(uuid);
--   DROP FUNCTION IF EXISTS public.set_profile_gender(uuid, text);
--   DROP FUNCTION IF EXISTS public._can_access_profile_gender(uuid, uuid);
--   DROP FUNCTION IF EXISTS public.guard_profile_gender_direct_write();
--   ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_gender_chk;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS gender;  -- drops any saved gender values
