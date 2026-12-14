-- 0151_one_role_per_user_cleanup  (Ryan, Dec 14, 2026 — one role per person, part 2 of 3; Jordan approved Dec 14)
-- Needs 0150 (app_role_rank). Idempotent: a second run backs up nothing new and deletes nothing.
-- Why: until Dec 7 an invite added the chosen role ON TOP of the team_member row the signup trigger
-- (handle_new_user_role) always inserts, so 23 people had 2+ rows (47 rows). Keep each person's HIGHEST role
-- (same ranking as get_user_role) and delete the rest. Live check Dec 14: 24 rows to delete
-- (23 team_member + Tinisha Rice-Williams' manager row; she keeps admin).
--   1. Copy every row of every person who has 2+ rows into public.user_roles_backup_20261214 (same ids).
--   2. Delete every row that has a higher-ranked row for the same person.
-- Undo: SHARED_WORKSPACE/undo/0151_one_role_per_user_cleanup.down.sql (puts the backed-up rows back).

CREATE TABLE IF NOT EXISTS public.user_roles_backup_20261214 (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz,
  updated_at timestamptz,
  backed_up_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_roles_backup_20261214 ENABLE ROW LEVEL SECURITY;  -- no policies: app users can't read it
REVOKE ALL ON public.user_roles_backup_20261214 FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_roles_backup_20261214 TO service_role;

INSERT INTO public.user_roles_backup_20261214 (id, user_id, role, created_at, updated_at)
SELECT ur.id, ur.user_id, ur.role, ur.created_at, ur.updated_at
FROM public.user_roles ur
WHERE ur.user_id IN (SELECT user_id FROM public.user_roles GROUP BY user_id HAVING count(*) > 1)
ON CONFLICT (id) DO NOTHING;

-- (user_id, role) is UNIQUE, so (rank, role name) orders each person's rows strictly: exactly one row survives.
DELETE FROM public.user_roles ur
USING public.user_roles k
WHERE k.user_id = ur.user_id
  AND k.id <> ur.id
  AND (public.app_role_rank(k.role), k.role::text) < (public.app_role_rank(ur.role), ur.role::text);
