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
