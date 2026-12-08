# Permanent delete — "Former employee" (Option B)

## What I found (checked live, read-only)
- Today's `user-service` action `delete` is dangerous: it deletes the person's time_punches, wage_history, checklist_submissions, messages, past shifts and logbook entries, then calls `auth.admin.deleteUser`. No screen calls it today, and nothing calls `delete-auth-user` either. `delete-auth-user` is a `case` inside user-service, not a separate function.
- Deleting the login (`auth.users`) cascades to `profiles`, and from there to time_punches, wage_history, tip_distributions, croo_cash_transactions, checklist_submissions, i9_documents, i9_document_requests, employee_writeups, performance_reviews, read_and_sign_*, event_attendees, support_tickets/messages, theo_chat_messages, auto_punch_events, onboarding_completions, holidays, announcement posts/comments/reactions, theo_action_log, and others. That confirms the approach: ban the login and never delete it.
- There are 16 required (NOT NULL), no-action links to profiles, not 13: chats.created_by, chat_members.user_id, messages.sender_id, employee_notes.created_by, shift_offers.offered_by_user_id, logbook_entries.created_by, food_safety_audits.uploaded_by, catering_orders.created_by, temporary_tasks.created_by, employee_writeups.created_by, performance_reviews.created_by, i9_document_requests.requested_by, i9_audit_log.performed_by, i9_audit_log.employee_id, task_subtask_completions.completed_by and inventory_transfers.transferred_by. There is also one link to the login: punch_clock_pairing_codes.created_by. The migration snapshots every one that has rows for inactive people.
- profiles also has the self-link `profiles.invited_by` (no action, nullable). It is kept.
- The profiles table has no address or emergency-contact columns. The personal fields are email, full_name, nickname, phone_number, birthday, profile_photo_url, weekly_availability, ui_prefs and app_version. The PIN columns (employee_pin, pin_pending, pin_pending_plaintext, pin_pending_set_at/by) are left out of every backup. I propose also setting employee_pin and pin_pending* to null on delete, so no PIN survives on a Former employee. Please confirm.
- Triggers on profiles UPDATE: guard_all_locations_enabled, guard_archived_croo_cash, trg_guard_hourly_wage (fires on is_active, which we don't change), trg_normalize_profile_person_names (would keep "Former employee" as-is), trg_revoke_sessions_on_deactivate (only when is_active changes) and update_profiles_updated_at. None of them notifies anyone or touches punch or labor data.
- Other triggers: scheduled_shifts DELETE → trg_log_scheduled_shift_change (writes the change log only, no notification). shift_offers → shift_offer_push fires on INSERT/UPDATE of status, not DELETE. user_locations DELETE → removes location chat memberships (fine). user_roles → log_role_change fires on UPDATE only.
- Future shifts may have shift_offers/claims. We don't delete or update shift_offers, so shift_offer_push can't fire. If a future shift has an offer row, the delete refuses with "Cancel this person's open shift offers first". It never touches offers silently. No suppression setting is needed.
- The profile-photo upload path wasn't found in EmployeeProfileDialog. Step 1 of the build is to find the bucket and path, and storage cleanup targets only that. I-9 (`i9-documents`) is never touched.

## Build order
1. Migration `0131_perm_delete_employee.sql` (shown to you before applying):
   - `profiles.deleted_at timestamptz null`, `profiles.deleted_by uuid null`, plus a partial index on deleted_at.
   - Schema `backup_permdelete_20261208`, with REVOKE ALL from PUBLIC, anon and authenticated. Its tables:
     - a snapshot of the 16 restrict links above, for rows of currently inactive people;
     - `profiles_inactive`, with no PIN or hash columns;
     - `deleted_rows` (deletion id, table, row jsonb, deleted_by/at);
     - `perm_delete_audit` (caller, target id, when, per-table counts jsonb, auth_ban result, storage_removed, warnings). Keep 90 days, noted only, no cron.
   - `public.perm_delete_employee(_caller uuid, _target uuid) returns jsonb`, SECURITY DEFINER, `search_path = public, pg_temp`, EXECUTE granted to service_role only. It runs the guards a–h exactly as specified: org from organization_members ∪ the orgs of the person's stores, multi-org requires org admin of all, no org means super admin only, FOR UPDATE lock, tablet-account check, open clock-in check, already-deleted check, plus the open-offer check above. It then backs up the rows, deletes the listed tables and future scheduled_shifts (store-local today via `_location_business_date`), clears toast_employee_mappings.croo_user_id, scrubs the profile, and inserts the audit row. Errors use distinct codes so the function can map them to 403 or 409.
   - `public.perm_delete_employee_restore(_audit_id uuid)` (service_role only) is the compensating step if the login ban fails. It re-inserts the backed-up rows, restores the profile and clears deleted_at.
   - `public.perm_delete_audit_finish(_audit_id, _auth jsonb, _storage jsonb)` (service_role only).
2. `user-service`: rewrite `handleDelete`. The caller comes from the JWT only, and the body is Zod `{ userId: uuid }`. Steps: run the RPC, then the ban (`updateUserById` with ban_duration 876000h, `former-<id>@deleted.invalid`, email_confirm true, empty metadata, phone null, which sends no email), then sign out the sessions. If the ban fails, restore and return the error. Then remove the photo from storage (a failure there comes back as a warning) and finish the audit row. Status codes: 401 / 403 "Not allowed" / 409. Tighten `delete-auth-user`: super admin only, refuse if a profile exists ("Use Permanently delete") or if it is a tablet account. Then deploy user-service.
3. Shared countdown: extract `useConfirmCountdown(open, seconds)` from OpenHistoricalCountDialog. The inventory dialog uses it with identical behaviour, and ActiveSwitchCard stays unchanged unless it can adopt the hook with no visible change.
4. `PermanentDeleteEmployeeDialog.tsx` with the title, body and buttons as specified, and the countdown label "Permanently delete in Ns…". On success it shows a toast, closes, and refreshes the users list. On error it shows the server message.
5. EmployeeProfileDialog → Admin Controls: a divider, then a full-width red outline "Permanently delete" button. A pure `canPermanentlyDelete(viewer, target)` helper decides visibility. Viewer must be super admin, or org admin with the target's org resolved client-side for display only (the server re-checks). Target must be inactive, not self, not super admin and not org admin.
6. People lists: the Users Active/Inactive queries exclude rows where `deleted_at` is set. I'll grep every selectable-people picker that reads profiles (schedule roster, chat new-member, assign pickers, Theo employee lists) and add the same filter. History views are left as they are, so they show "Former employee".
7. Tests:
   - Vitest for the countdown hook (disabled until 0, resets on reopen), the inventory dialog's behaviour, dialog visibility, and the helper.
   - PGlite SQL tests of `perm_delete_employee`, following the existing locationAccessGuard pattern: each guard; the kept tables untouched; time_punches row count unchanged; future-only shift delete; backup and restore round-trip.
   - Deno tests for the user-service status mapping and for the ban-failure restore, with mocks.
   - No live deletes.
8. HANDOFF entry, IN-PROGRESS, as specified, plus an AGENTS.md rule: "Never delete auth users with a profile; permanent delete = perm_delete_employee + login ban."

## Not touched
Punch clock, tablet pairing, PIN lookup, time_punches and its triggers, labor recompute, generated client files. Nothing is published and no emails, pushes or notifications are sent.

## Open for you
Please confirm two things: clearing the PIN columns on delete, and refusing when a future shift has an offer (rather than deleting the offer).
