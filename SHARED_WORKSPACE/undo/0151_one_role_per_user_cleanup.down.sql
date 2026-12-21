-- UNDO 0151_one_role_per_user_cleanup: puts the deleted rows back from the backup table (same ids).
-- If 0152 (one-role index) is applied, undo 0152 FIRST or these inserts are refused.
-- Leaves public.user_roles_backup_20261214 in place (drop it by hand once nobody needs it).
INSERT INTO public.user_roles (id, user_id, role, created_at, updated_at)
SELECT b.id, b.user_id, b.role, b.created_at, b.updated_at
FROM public.user_roles_backup_20261214 b
WHERE NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.id = b.id)
ON CONFLICT DO NOTHING;
