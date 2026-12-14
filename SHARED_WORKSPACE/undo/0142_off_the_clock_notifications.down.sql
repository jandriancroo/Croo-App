-- Undo 0142 off-the-clock. Re-create _shift_offer_push from 0069 to drop data.kind (harmless if left).
DROP FUNCTION IF EXISTS public.my_dnd_on();
DROP FUNCTION IF EXISTS public.mark_inbox_seen(uuid[]);
DROP TABLE IF EXISTS public.notification_inbox;
DROP TRIGGER IF EXISTS trg_role_dnd_audit ON public.role_dnd_settings;
DROP FUNCTION IF EXISTS public.set_role_dnd_audit();
DROP TABLE IF EXISTS public.role_dnd_settings;
