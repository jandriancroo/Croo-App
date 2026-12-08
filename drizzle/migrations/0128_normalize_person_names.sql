-- 0128: One server-side person-name normalizer. The all-lowercase branch is Ryan's addition.
-- Name columns only; no auth/Toast/audit/snapshot/PIN/punch-clock/Time Tracking writes.
CREATE FUNCTION public.normalize_person_name(input text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  trimmed text;
  tokens text[];
  word text;
  mc text[];
  i integer;
BEGIN
  IF input IS NULL THEN RETURN input; END IF;
  trimmed := regexp_replace(input, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF trimmed = '' OR trimmed !~ '[[:alpha:]]' THEN RETURN input; END IF;
  IF trimmed <> upper(trimmed) AND trimmed <> lower(trimmed) THEN RETURN input; END IF;
  tokens := string_to_array(initcap(regexp_replace(trimmed, '[[:space:]]+', ' ', 'g')), ' ');
  FOR i IN 1..array_length(tokens, 1) LOOP
    word := tokens[i];
    -- Mc plus at least two more letters; never invent an apostrophe or special-case Mac.
    FOR mc IN SELECT regexp_matches(word, '\m(Mc[[:alpha:]]{2,})\M', 'g') LOOP
      word := replace(word, mc[1], 'Mc' || upper(substr(mc[1], 3, 1)) || substr(mc[1], 4));
    END LOOP;
    IF i > 1 AND lower(word) = ANY (ARRAY['de','del','della','der','den','van','von','da','di','du','la','le']) THEN
      word := lower(word);
    END IF;
    tokens[i] := word;
  END LOOP;
  RETURN array_to_string(tokens, ' ');
END;
$$;
REVOKE EXECUTE ON FUNCTION public.normalize_person_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_person_name(text) TO authenticated, service_role;
-- Required exception: job_applications permits anon INSERT. This pure string function
-- has no table access; invoker triggers need anon EXECUTE to preserve public applications.
GRANT EXECUTE ON FUNCTION public.normalize_person_name(text) TO anon;

CREATE FUNCTION public.normalize_profile_person_names()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.full_name := public.normalize_person_name(NEW.full_name);
  NEW.nickname := public.normalize_person_name(NEW.nickname);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.normalize_profile_person_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_profile_person_names() TO authenticated, service_role;
CREATE TRIGGER trg_normalize_profile_person_names
BEFORE INSERT OR UPDATE OF full_name, nickname ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.normalize_profile_person_names();

CREATE FUNCTION public.normalize_application_person_name()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.full_name := public.normalize_person_name(NEW.full_name);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.normalize_application_person_name() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_application_person_name() TO authenticated, service_role;
CREATE TRIGGER trg_normalize_application_person_name
BEFORE INSERT OR UPDATE OF full_name ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.normalize_application_person_name();

-- All existing triggers and their bodies were reviewed before cleanup: no UPDATE sends
-- or enqueues email, notifications, push, or webhooks. Signup alerts are INSERT-only.
-- Lock against concurrent changes so the backups and updates share one snapshot.
LOCK TABLE public.profiles, public.job_applications IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.name_fix_backup_profiles_20261207 AS
SELECT id, full_name, nickname, now() AS backed_up_at FROM public.profiles
WHERE (full_name ~ '[[:alpha:]]' AND (btrim(full_name) = upper(btrim(full_name)) OR btrim(full_name) = lower(btrim(full_name))))
   OR (nickname ~ '[[:alpha:]]' AND (btrim(nickname) = upper(btrim(nickname)) OR btrim(nickname) = lower(btrim(nickname))));
GRANT ALL ON public.name_fix_backup_profiles_20261207 TO service_role;
ALTER TABLE public.name_fix_backup_profiles_20261207 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.name_fix_backup_profiles_20261207 FROM PUBLIC, anon, authenticated;
-- Deliberately NO policies: backups are not available to application users.
CREATE TABLE public.name_fix_backup_applications_20261207 AS
SELECT id, full_name, now() AS backed_up_at FROM public.job_applications
WHERE full_name ~ '[[:alpha:]]' AND (btrim(full_name) = upper(btrim(full_name)) OR btrim(full_name) = lower(btrim(full_name)));
GRANT ALL ON public.name_fix_backup_applications_20261207 TO service_role;
ALTER TABLE public.name_fix_backup_applications_20261207 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.name_fix_backup_applications_20261207 FROM PUBLIC, anon, authenticated;
-- Deliberately NO policies. Keep both backups until Jordan confirms the names.

-- Preserve every non-name column, including updated_at: suspend only these existing
-- timestamp triggers for this locked, transactional cleanup, then restore immediately.
ALTER TABLE public.profiles DISABLE TRIGGER update_profiles_updated_at;
ALTER TABLE public.job_applications DISABLE TRIGGER update_job_applications_updated_at;
UPDATE public.profiles p
SET full_name = public.normalize_person_name(b.full_name), nickname = public.normalize_person_name(b.nickname)
FROM public.name_fix_backup_profiles_20261207 b
WHERE p.id = b.id AND (p.full_name IS DISTINCT FROM public.normalize_person_name(b.full_name)
  OR p.nickname IS DISTINCT FROM public.normalize_person_name(b.nickname));
UPDATE public.job_applications a SET full_name = public.normalize_person_name(b.full_name)
FROM public.name_fix_backup_applications_20261207 b
WHERE a.id = b.id AND a.full_name IS DISTINCT FROM public.normalize_person_name(b.full_name);
ALTER TABLE public.profiles ENABLE TRIGGER update_profiles_updated_at;
ALTER TABLE public.job_applications ENABLE TRIGGER update_job_applications_updated_at;

-- FAST UNDO (privileged session; one transaction, otherwise triggers re-normalize):
-- BEGIN;
-- LOCK TABLE public.profiles, public.job_applications IN SHARE ROW EXCLUSIVE MODE;
-- ALTER TABLE public.profiles DISABLE TRIGGER trg_normalize_profile_person_names;
-- ALTER TABLE public.job_applications DISABLE TRIGGER trg_normalize_application_person_name;
-- ALTER TABLE public.profiles DISABLE TRIGGER update_profiles_updated_at;
-- ALTER TABLE public.job_applications DISABLE TRIGGER update_job_applications_updated_at;
-- UPDATE public.profiles p SET full_name = b.full_name, nickname = b.nickname
-- FROM public.name_fix_backup_profiles_20261207 b WHERE p.id = b.id;
-- UPDATE public.job_applications a SET full_name = b.full_name
-- FROM public.name_fix_backup_applications_20261207 b WHERE a.id = b.id;
-- ALTER TABLE public.profiles ENABLE TRIGGER trg_normalize_profile_person_names;
-- ALTER TABLE public.job_applications ENABLE TRIGGER trg_normalize_application_person_name;
-- ALTER TABLE public.profiles ENABLE TRIGGER update_profiles_updated_at;
-- ALTER TABLE public.job_applications ENABLE TRIGGER update_job_applications_updated_at;
-- COMMIT;
-- This restores ALL backed-up names; review later name edits before running it.
-- To stop future normalization separately (does not restore data):
-- DROP TRIGGER trg_normalize_profile_person_names ON public.profiles;
-- DROP TRIGGER trg_normalize_application_person_name ON public.job_applications;
-- DROP FUNCTION public.normalize_profile_person_names();
-- DROP FUNCTION public.normalize_application_person_name();
-- DROP FUNCTION public.normalize_person_name(text);
-- Drop backup tables only after Jordan confirms names look right (separate migration).
