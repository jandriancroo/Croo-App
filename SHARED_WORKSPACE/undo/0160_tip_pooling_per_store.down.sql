-- Undo 0160: removes the per-store tip pooling switch. App falls back to syncing tips (default on).
ALTER TABLE public.location_settings DROP COLUMN IF EXISTS tip_pooling_enabled;
