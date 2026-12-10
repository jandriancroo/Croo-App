-- Undo for drizzle/migrations/0138_temporary_availability_blocks.sql.
-- WARNING: drops every saved temporary availability block. Back up first if any rows exist:
--   CREATE TABLE backup_temp_avail_YYYYMMDD AS SELECT * FROM public.temporary_availability_blocks;
-- Ship the frontend revert first (or together): the app reads this table.
DROP TABLE IF EXISTS public.temporary_availability_blocks; -- drops its policies, trigger and index too
DROP FUNCTION IF EXISTS public._temporary_availability_blocks_guard();
DROP FUNCTION IF EXISTS public.can_manage_temporary_availability(uuid);
