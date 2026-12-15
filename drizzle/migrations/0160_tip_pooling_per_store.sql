-- 0160: per-store tip pooling switch (Jordan, Dec 15 2026).
-- Default ON so every existing store keeps today's behavior (pay period close syncs tips).
-- OFF = pay period close skips the POS tip sync for that store.
-- Additive only. No RLS change: writes stay under the existing
-- "Admins can manage location settings" policy on location_settings.
ALTER TABLE public.location_settings
  ADD COLUMN IF NOT EXISTS tip_pooling_enabled boolean NOT NULL DEFAULT true;
