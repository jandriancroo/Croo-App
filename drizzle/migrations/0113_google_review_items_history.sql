-- Google review history per store. Written only by google-reviews-service
-- (service role): the hourly check asks Google for rating + count only; the
-- reviews call runs only when the store has no stored reviews yet or the count
-- went up, and only new Google review IDs are inserted (never overwritten or
-- deleted). There is no 7-day freshness pull any more.
CREATE TABLE public.location_google_review_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  google_review_id text NOT NULL CHECK (length(btrim(google_review_id)) > 0),
  publish_time timestamptz,
  review jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (location_id, google_review_id)
);
CREATE INDEX location_google_review_items_loc_time_idx
  ON public.location_google_review_items (location_id, publish_time DESC NULLS LAST);

COMMENT ON TABLE public.location_google_review_items IS
  'Accumulating Google reviews per store (Places API New), one row per Google review ID. Written only by google-reviews-service (service role); read by store staff.';

REVOKE ALL ON public.location_google_review_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.location_google_review_items TO authenticated;
GRANT ALL ON public.location_google_review_items TO service_role;

ALTER TABLE public.location_google_review_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Store staff can read Google review items"
  ON public.location_google_review_items
  FOR SELECT
  TO authenticated
  USING (public.has_location_access((select auth.uid()), location_id));

-- Backfill from the legacy array (real Google IDs only).
INSERT INTO public.location_google_review_items (location_id, google_review_id, publish_time, review)
SELECT g.location_id, e->>'id', nullif(e->>'publishTime', '')::timestamptz, e
  FROM public.location_google_reviews g
  CROSS JOIN LATERAL jsonb_array_elements(g.reviews) e
 WHERE e->>'id' LIKE 'places/%'
ON CONFLICT (location_id, google_review_id) DO NOTHING;

COMMENT ON COLUMN public.location_google_reviews.reviews IS
  'DEPRECATED: legacy 5-review snapshot; replaced by location_google_review_items. No longer written.';

-- Same columns, types and access rules; reviews = 5 newest stored items.
CREATE OR REPLACE FUNCTION public.get_location_google_reviews(_location_id uuid)
RETURNS TABLE (
  location_id uuid,
  rating numeric,
  user_rating_count integer,
  reviews jsonb,
  google_maps_uri text,
  fetched_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.location_id, g.rating, g.user_rating_count,
         COALESCE((
           SELECT jsonb_agg(t.review ORDER BY t.publish_time DESC NULLS LAST, t.created_at DESC)
             FROM (
               SELECT i.review, i.publish_time, i.created_at
                 FROM public.location_google_review_items i
                WHERE i.location_id = g.location_id
                ORDER BY i.publish_time DESC NULLS LAST, i.created_at DESC
                LIMIT 5
             ) t
         ), '[]'::jsonb) AS reviews,
         g.google_maps_uri, g.fetched_at
    FROM public.location_google_reviews g
   WHERE g.location_id = _location_id
     AND g.active
     AND g.rating IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND public.has_location_access(auth.uid(), _location_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.ovation_location_mappings m WHERE m.location_id = _location_id
     );
$$;

REVOKE EXECUTE ON FUNCTION public.get_location_google_reviews(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_location_google_reviews(uuid) TO authenticated;