-- Compatibility for 0135: keep existing audit actions and allow its four new actions.
ALTER TABLE public.pin_pending_audit DROP CONSTRAINT pin_pending_audit_action_check;
ALTER TABLE public.pin_pending_audit ADD CONSTRAINT pin_pending_audit_action_check
CHECK (action IN ('self_set', 'admin_set_on_behalf', 'nudged', 'punch_clock_set',
                 'self_set_rejected_duplicate', 'admin_edit_six_digit',
                 'pins_wiped_on_delete', 'restored_with_new_pin'));