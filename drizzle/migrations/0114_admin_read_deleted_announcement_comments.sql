-- Announcement comments: let admin-and-up read soft-deleted comments at the database level.
-- Same policy name, same command (FOR SELECT), same role (TO authenticated), same permissive type
-- (PERMISSIVE is the default, so it is not repeated).
-- Only change: soft-deleted rows become visible to admin-and-up instead of hidden from everyone.
-- Regular users still never see deleted rows; the post-readable EXISTS condition is kept exactly as it was.

DROP POLICY IF EXISTS "Comments readable when post readable" ON public.announcement_comments;

CREATE POLICY "Comments readable when post readable"
ON public.announcement_comments
FOR SELECT
TO authenticated
USING (
  (EXISTS (
    SELECT 1
    FROM public.announcement_posts p
    WHERE p.id = announcement_comments.post_id
  ))
  AND (
    announcement_comments.deleted_at IS NULL
    OR public.has_role_or_higher(auth.uid(), 'admin')
  )
);