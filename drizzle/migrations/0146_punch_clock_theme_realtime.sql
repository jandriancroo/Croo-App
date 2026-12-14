-- Punch clock live theme updates (theme wiring fix 3). Jordan named this ship on the Dec 13, 2026 call.
-- Written by Ryan (Grok Bot) directly in git.
--
-- Adds public.location_settings and public.punch_clock_templates to the supabase_realtime publication
-- so an open punch clock tablet hears theme picks, theme edits, schedule changes and the Birthday
-- Events switch without a reload. The app filters to its own store (location_id=eq.<store>).
--
-- Realtime only delivers rows the subscriber can already SELECT under RLS. Read rules are unchanged:
-- the paired tablet already reads both tables at its own store ("Punch device can read ... at its
-- location" policies). No table, column, policy, trigger or function is changed, and replica identity
-- stays default. Nothing here reads or writes time_punches, PINs, labor_rules or clock logic.
--
-- The app also polls every 60 s and re-reads on reconnect / when the screen becomes visible, so it
-- still works (just slower) if this is not applied.
--
-- Idempotent: safe to run twice; skips cleanly where the publication does not exist.
-- Undo: SHARED_WORKSPACE/undo/0146_punch_clock_theme_realtime.down.sql

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'location_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.location_settings;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'punch_clock_templates'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.punch_clock_templates;
    END IF;
  END IF;
END
$$;
