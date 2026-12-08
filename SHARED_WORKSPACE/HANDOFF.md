<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.

Convention for every MD file in this tree:
  - Entries are dated and attributed: [YYYY-MM-DD · Author: Lovable/Claude/Jordan]
  - Each item has STATUS: OPEN / IN-PROGRESS / DONE / WONTFIX
  - Newest entries at top
  - Never delete old entries — strike-through (~~text~~) or mark "SUPERSEDED by <link>"
    so history is preserved (same archive-don't-delete discipline as the data)
-->

# Handoff

Cross-session handoff log. Newest entry at top. Never delete an old entry — strike it through or mark it SUPERSEDED.

## [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] Person name normalization — STATUS: DONE (built; Ryan publishes)

- Files: drizzle/migrations/0128_normalize_person_names.sql; tool-managed drizzle/migrations/meta/{_journal.json,0128_snapshot.json} and src/integrations/supabase/types.ts; src/lib/personNameNormalization.test.ts; vitest.config.ts and vitest.database.config.ts (register isolated SQL tests); roadmap.md; this HANDOFF entry. Project memory records the permanent name-only rules. No client-side name capitalizers or production client changes.
- Migration 0128 is applied to Lovable Cloud (the same instance serves preview and live). No publish or edge-function deploy. Ryan verifies and publishes separately; these database rules and the cleanup are already active.
- Function: public.normalize_person_name(text), PL/pgSQL, SECURITY INVOKER, IMMUTABLE, SET search_path = public, pg_temp. Entirely uppercase and entirely lowercase only (lowercase is Ryan's addition); mixed-case input is byte-for-byte unchanged, including whitespace. NULL/blank unchanged. Rewritten names trim/collapse whitespace, initcap hyphens/apostrophes, conservative Mc with 4+ letters, no Mac exception, no invented apostrophes, and lowercase approved particles only after the first token. VANCULIN becomes Vanculin; OBRIEN becomes Obrien.
- Triggers: trg_normalize_profile_person_names BEFORE INSERT OR UPDATE OF full_name, nickname on public.profiles, calling normalize_profile_person_names(); trg_normalize_application_person_name BEFORE INSERT OR UPDATE OF full_name on public.job_applications, calling normalize_application_person_name(). Both helpers SECURITY INVOKER with SET search_path = public, pg_temp; they assign ONLY NEW.full_name / NEW.nickname. Updates naming only unrelated columns do not fire them. A combined profile name/PIN update rewrites only the name text; no PIN logic changed.
- Security: EXECUTE revoked from PUBLIC and anon on all three functions, then granted to authenticated and service_role. The ONLY anon exception is EXECUTE on normalize_person_name(text), a pure string function with no table access: existing job_applications INSERT policy applies to anon and authenticated WITH CHECK true, so the invoker trigger must be able to call it. Live has_function_privilege verifies anon=true for the pure helper, anon=false for both trigger helpers, authenticated/service_role=true for all three; no SECURITY DEFINER introduced. Owner/platform-managed grants remain platform-managed and were not altered.
- Backup and cleanup: public.name_fix_backup_profiles_20261207 holds 30 original id/full_name/nickname rows; public.name_fix_backup_applications_20261207 holds 8 original id/full_name rows, each with backed_up_at. RLS enabled, no policies, ALL revoked from PUBLIC/anon/authenticated, service_role grant only for privileged recovery (plus automatic platform-managed access). Live checks confirm zero anon/authenticated privileges. All 30 profiles and 8 applications changed; zero uppercase/lowercase names remain, no nicknames needed cleanup. All changed old/new name pairs reviewed.
- Preflight: listed and read every existing trigger/function on both tables. Profiles: assign_pin_on_insert (INSERT only), guard_archived_croo_cash, on_user_signup (INSERT only), trg_guard_hourly_wage (named guarded columns only), trg_revoke_sessions_on_deactivate (is_active only), update_profiles_updated_at. Applications: trg_validate_job_application_location (location/organization columns only), update_job_applications_updated_at. No UPDATE path sends/enqueues emails, notifications, push or webhooks. Existing timestamp triggers were temporarily disabled ONLY within the locked migration transaction to preserve updated_at during cleanup; both reenabled and confirmed live. No existing trigger/function definition was edited.
- Verification: 36 isolated PostgreSQL tests pass against the exact applied migration: casing rules, NULL/blank/spaces, backup selection, name-only cleanup preserving timestamps/other fields, authenticated name inserts/combined updates, unrelated-column trigger bypass, anonymous application insert while trigger-helper EXECUTE is denied, RLS/privileges, invoker/immutability, and executable documented undo. Fake tables only; no test users or live anonymous inserts. Build check passed. Live SELECT checks confirm counts, original/current names, backup security, function grants and enabled trigger definitions. Direct helper invocation through the read-only query tool was denied by its execution permissions; no extra grant was added for that tool. No physical-device or live-form submission test (avoids creating real applications).
- Fast undo: execute the exact transaction in the migration comment using a privileged session. BEGIN; lock both tables; DISABLE TRIGGER trg_normalize_profile_person_names on profiles and trg_normalize_application_person_name on job_applications; also disable update_profiles_updated_at and update_job_applications_updated_at to preserve timestamps. UPDATE public.profiles p SET full_name = b.full_name, nickname = b.nickname FROM public.name_fix_backup_profiles_20261207 b WHERE p.id = b.id; UPDATE public.job_applications a SET full_name = b.full_name FROM public.name_fix_backup_applications_20261207 b WHERE a.id = b.id; ENABLE all four named triggers; COMMIT. Review subsequent name edits first: undo restores all backed-up originals. Reverting Git alone does not undo applied data/schema.
- Stop normalization separately: DROP TRIGGER trg_normalize_profile_person_names ON public.profiles; DROP TRIGGER trg_normalize_application_person_name ON public.job_applications; DROP FUNCTION public.normalize_profile_person_names(); DROP FUNCTION public.normalize_application_person_name(); DROP FUNCTION public.normalize_person_name(text); submit as a separate migration if needed. Keep backups for recovery.
- Open: Jordan confirms names look right; ONLY THEN drop public.name_fix_backup_profiles_20261207 and public.name_fix_backup_applications_20261207 in a separate migration. Ryan handles publishing after verification.
- Name columns only. Touch NO employee_pin, pin_pending*, time_punches, or punch-clock tables, and no Toast or auth columns. EmployeeProfileDialog saves full_name and employee_pin in one UPDATE; the trigger rewrites name text only.
- NO emails or notifications sent to anyone as part of this work. Already-sent "just joined the team" emails are not resent (their dedup key is user id + recipient, not the name).
- No auth.users or user_metadata touched. No test users created or real staff edited to test. No PINs, hashes or secrets printed. No publishing.
- Do NOT touch Toast name columns (toast_employees, toast_employee_mappings, toast_shifts), audit/snapshot name columns, auth.users metadata, or any punch-clock / PIN / time_punches / Time Tracking column or table. hiringNames.ts stays trim-only; toastNames is not reused.
- Punch clock / PIN lookup / device pairing / Time Tracking / croo-builder: not touched.

## [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] CrooHQ Knowledge Base — STATUS: DONE

- Files: src/pages/KnowledgeBase.tsx (+ .test.tsx); src/lib/knowledgeBase.ts (+ .test.ts and .security.test.ts); src/components/knowledge-base/{KbArticleEditor,KbArticleBody,KbHighlights}.tsx and AGENTS.md; src/App.tsx (protected lazy route); src/components/Layout.tsx (desktop profile and mobile side menu only); SHARED_WORKSPACE/knowledge_base/README.md. Generated types and migration metadata refreshed by the migration tool.
- Migration: drizzle/migrations/0127_knowledge_base.sql. Five global kb_* tables, eleven categories only (no articles), weighted prefix/English-stemmed search, tag synchronization and updated_at triggers. Private kb-images bucket created through Storage API (PNG/JPEG/WebP, 5 MB).
- Security: all kb_* RLS on; reads TO authenticated, drafts super-admin-only; every write uses is_super_admin(auth.uid()), never the broader role hierarchy. search_kb is SECURITY INVOKER, authenticated only. Image policies bucket-scoped; signed URLs only. Search highlights render escaped text and mark elements, no HTML injection.
- Reuses AiMarkdownRenderer unchanged, resolving private markdown image paths before rendering; no Theo integration. No emails or notifications sent, no articles seeded; published to croohq.com, no edge-function deploy.
- Published to croohq.com 2026-12-07 ~4:26 PM PT (Ryan, via Lovable publish; new bundle index-D22yKDmO.js with KnowledgeBase chunk). No edge functions deployed.
- Undo: revert this ship's commit; DROP FUNCTION public.search_kb(text); DROP TABLE public.kb_article_tags, public.kb_article_categories; DROP TABLE public.kb_articles, public.kb_tags, public.kb_categories; DROP FUNCTION public.kb_sync_tags(); DROP FUNCTION public.kb_stamp_article(); DROP POLICY kb_images_read ON storage.objects; DROP POLICY kb_images_insert ON storage.objects; DROP POLICY kb_images_update ON storage.objects; DROP POLICY kb_images_delete ON storage.objects; remove kb-images through Storage API after reviewing any uploaded images. Undo deletes Knowledge Base content if any has subsequently been authored; back it up first.
- Verification: 18 tests passed (6 pure helpers, 8 isolated SQL security/search, 4 page interactions); production build and typecheck passed. Read-only signed-in desktop/390px phone preview checks passed for category/search/editor and both menu links, with all writes and edge-function sends intercepted.
- Open: articles being drafted by Pam; Theo phase 2. Physical iPhone/Android test and live article-save/upload checks not performed (no test content written). kb-images bucket was created via Storage API, not in 0127 — a fresh DB rebuild needs it recreated (private, 5 MB, png/jpeg/webp).
- Punch clock / PIN / Time Tracking / croo-builder / theo_knowledge: not touched.

## [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] Invite role fix — STATUS: DONE

- File/function: supabase/functions/user-service/index.ts, handleInvite only (the "// Assign role" block).
- Cause: the handle_new_user_role trigger on auth.users inserts a team_member row when handleInvite calls createUser; the role upsert (onConflict 'user_id,role') then added a second row, and the Users list picks the first row it finds — so every invite landed as team_member.
- Fix: upsert { user_id, role } first (so a failed insert never leaves the user role-less), then delete this new user's rows where role <> picked role (only the trigger's auto team_member row); skipped when the picked role is team_member. Both errors throw.
- Role ceiling: before createUser, the picked role must be one the invite form offers (team_member, shift_manager_in_training, scheduling_manager, shift_manager, manager, admin, org_admin) and has_role_or_higher(inviter, role) must pass; super_admin is never invitable. has_role_or_higher has no scheduling_manager entry, so that role requires has_role_or_higher(inviter, 'manager'). Denials use the same generic 403.
- Undo: revert the commit; the old behavior was the upsert on conflict 'user_id,role'.
- Punch clock / PIN lookup / device pairing / Time Tracking / croo-builder: not touched.

## [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] Invite flow fix + invite bounce tracking — STATUS: DONE

- Files: supabase/functions/_shared/emailValidation.ts (+ src/lib/emailValidation.test.ts), supabase/functions/user-service/index.ts (handleInvite, handleResendInvite, new public action check-recovery-token), supabase/functions/email-queue-sender/index.ts (recordBounces helper + checkInviteDelivery), src/hooks/useUserManagementData.tsx, src/components/users/UserManagementDialogs.tsx, src/components/users/EmployeeProfileDialog.tsx (uses the shared status badge, Reset Password disabled in flight), src/pages/ResetPassword.tsx, src/lib/auth.tsx (checkFirstLogin skips while croo_recovery_in_progress is set).
- Reset page on-load check fails open: a server/network error (user-service returns 503 'unavailable') shows the password form and verifyOtp decides; only an explicit { valid: false } shows "This link is no longer valid".
- Migration: drizzle/migrations/0126_invite_requests_and_delivery_status.sql — table invite_requests (RLS on, no policies, service role only), check_recovery_token(text) (service role only), get_invite_delivery_status(uuid[]) (authenticated, scoped to targets the caller can manage), and email_queue_status_check widened to allow 'bounced' and 'complained' (the old bounce branch already wrote 'bounced', which the check rejected).
- Auth: invite needs super admin or has_location_access to payload.locationId; resend / reset password / email change need super admin or access to one of the target's stores. Every denial is the same 403.
- Dedupe: one requestId per dialog/action; same requestId or same person within 15 s returns { alreadySent: true } with no link and no email. Email dedup_key is now source_userId_requestId.
- Published to croohq.com 2026-12-07 ~10:37 AM PT, with edge functions user-service and email-queue-sender deployed.
- Undo: revert the commits; DROP FUNCTION public.check_recovery_token(text); DROP FUNCTION public.get_invite_delivery_status(uuid[]); DROP TABLE public.invite_requests; (optionally restore the old email_queue status check).
- Punch clock / PIN lookup / device pairing / Time Tracking / croo-builder: not touched.

## [2026-12-06 · Author: Ryan (Grok Bot) via Lovable] Cash log business-day fix — STATUS: DONE

- Files: src/lib/cashLogBusinessDay.ts (+ .test.ts), src/hooks/useLogBookData.tsx, src/components/logbook/LogBookNewEntrySheet.tsx, src/components/logbook/SafeCountForm.tsx, src/components/dashboard/CashHandlingTasks.tsx.
- Safe counts made "today" now file under the business date (getBusinessDateInTimezone), same as drawer counts; an explicitly picked past date is kept. The AM/PM slot check and the dashboard cash tasks use the business date too.
- AM/PM rule: after midnight but before the overnight cutoff → PM of the prior business day; otherwise AM before 15:00 (SAFE_COUNT_PM_START_HOUR), PM from 15:00. If that slot is taken, default to the other open slot. URL ?shift= and the manual toggle still win.
- Punch clock / time_punches / Time Tracking: not touched. Data cleanup of 3 Hemet safe-count rows done separately by Ryan with backup.

## [2026-12-05 · Author: Ryan (Grok Bot) via Lovable] COGS server function — STATUS: DONE (built, switch OFF, not published)

- What: public.get_period_cogs(p_location_id, p_start, p_end, p_count_id default null). Migration drizzle/migrations/0125_get_period_cogs.sql. It adds only the function, REVOKE ALL FROM PUBLIC, anon / GRANT EXECUTE TO authenticated, and idx_sales_cache_loc_date_net on sales_cache (location_id, sale_date) INCLUDE (net_sales).
- Security: SECURITY DEFINER, search_path = public, pg_temp. Access requires auth.uid(), has_location_access, (super admin or a user_locations row), and has_role_or_higher shift_manager. Every denial returns the same 42501. Range is checked after auth: start <= end and at most 370 days, else 22023.
- Switch: FEATURE_FLAGS.USE_SERVER_COGS in src/config/featureFlags.ts, default false. Only caller: src/lib/periodCogs.ts. Wired so far: useReportData COGS totals only.
- Not switched yet (locked Inventory feature, needs Jordan's "unlock please"): PeriodDetailPanel, COGSReport, LiteCogsPanel/liteCogs, the Inventory COGS pill. Also not switched: ai-assistant calculate_cogs.
- Undo: set the switch false or revert the commits. In the DB: DROP FUNCTION public.get_period_cogs(uuid,date,date,uuid); DROP INDEX public.idx_sales_cache_loc_date_net. No data was changed.
- Plan/benchmarks: /workspace/cogs-rpc-plan/PLAN.md (Ryan's box).
- Punch clock / time_punches / labor: not touched.
