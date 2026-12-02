# THEO_DATA.md — where Theo's answers come from

Last updated: 2026-10-14. Owner: Jordan. Written by Claude from a read-only audit by Lovable (saved at `.lovable/plan/theo-data-audit-read-only-nothing-changed-2026-10-02.md`) plus Claude's own read of `supabase/functions/ai-assistant/index.ts`; Task History documentation updated against the shared loaders and tools.

## How to use this file

- This is the map of what Theo knows and how far to trust it. It is the companion to `THEO_ABILITIES.md` (what Theo can do).
- See `THEO_ABILITIES.md` for the hands: every action's permissions, preview, save tap, recheck, Undo and example phrasing. The summary below stays here for context.
- Claude edits this file. Lovable builds from it and updates a row's Status only when a build changes it. Jordan approves changes.
- Before any Theo build, check the area's row here. If the row says the source is wrong, fix the source first.
- Inventory is out of scope for Theo for now. See `THEO_INVENTORY.md`. The one exception is item sales (top items and the promo tracker), which is sales data and stays in play.

## The rule: one number, one path

If a screen in the app shows a number, Theo must get that number from the same function the screen uses. Theo never rebuilds a calculation that an existing function already does. Every mismatch found in the audit came from Theo doing his own math beside the app's.

## Rules that apply to every area

| Rule | What it means | Where it lives | Theo today |
|---|---|---|---|
| Location time zone | Every date and time is in the store's own time zone | `location_settings.timezone` (the app reads it in `useLocationTimezone`) | OK (Round 1): read from `location_settings.timezone` per request, Pacific only if a store has none |
| Business day | A store's "day" starts at its morning cutover, not at midnight, so late closing punches belong to the day that just ended | `business_date(_location_id, _at)` and `business_day_window(_location_id, _date)` | OK (Round 1): "today" comes from `business_date`; punch, checklist and task day filters use `business_day_window`; punches are assigned to their business date |
| Published vs draft | Crew-facing answers use published schedules only | `schedules.is_published` | OK (Round 1): every schedule read filters published; no published week returns a marker (managers also get the draft count) |
| Local times and weekdays | Every time and date a manager reads is store-local with its weekday | every tool result | Every UTC timestamp in a tool result gets a `*_local` twin ("Thu Oct 1, 8:04 PM"), every date a `*_weekday`; the opening summary and system prompt show weekdays | OK (2026-10-02) | None |
| Role privacy | Wages and per-person pay only for manager and above | role check in `ai-assistant` | OK |

## What Theo can do today (actions)

All actions below are available in typed chat and voice. "Managers and up" means only `manager`, `admin`, `org_admin` and `super_admin`, AND `has_location_access` for this store. Shift managers, shift managers in training and team members get no actions. Brand admins get only `quick_nudge`, with store access.

Theo only builds a preview card. Nothing saves until the manager taps that card's save button; saying "yes" does not save. Most taps have a server recheck; quick-task creation uses the shared client save and database permissions without a separate recheck call. `cancel_pending_action` drops an open preview, and the wizard logs previews and saved actions in `theo_action_log`.

| Action | Who (role) | How it saves | Notes |
|---|---|---|---|
| `create_task` (quick task) | Managers and up, with store access | Preview → tap Create task → shared quick-task save under database permissions | Standard quick task for a person or role; no separate server recheck call |
| `create_event` | Managers and up, with store access | Preview → tap Add event → recheck → shared event save | One-time or recurring; categories, notes, role tags, daily-task and meeting flags. Creating a new category requires admin or above; managers can use existing categories |
| `cover_shift` | Managers and up, with store access | Preview → tap Confirm change → recheck → shared schedule save | Checked cover candidates; published weeks also run Update |
| `add_shift` | Managers and up, with store access | Preview → tap Add shift → recheck → shared schedule save | Checked day preview; a new week starts as a draft |
| `delete_shift` | Managers and up, with store access | Preview → tap Delete shift → recheck → shared schedule save | Refuses protected shifts; published weeks also run Update |
| `swap_shift` | Managers and up, with store access | Preview → tap Swap shifts → recheck → shared schedule save | Checks both shifts and people |
| `change_shift` | Managers and up, with store access | Preview → tap Change hours → recheck → shared schedule save | Checks the changed hours and conflicts |
| `send_message` (reply / new DM, build 6A) | Managers and up, with store access | Preview → tap Send → recheck → `src/lib/chatMessages.ts` | Replies can quote a message; new DMs reuse an existing DM; sensitive pay/discipline topics are blocked |
| `clock_punch` (build 6C) | Managers and up, with store access | Preview → tap Confirm → recheck → shared punch save; Undo available | Clock ONE named crew member in or out at this store, e.g. "clock in Cheyenne at 8:30"; never crew self clock-in through Theo |
| `quick_nudge` | Managers and up, plus `brand_admin`, with store access | Preview → tap Send nudge → recheck → `src/lib/quickNudges.ts` → `quick-nudge` | Checklist, task or event; defaults to eligible people on the clock, or explicitly confirmed named recipients; no Undo |
| `post_announcement` | Managers and up, with store access | Preview → tap Post announcement → recheck → `src/lib/feedPosts.ts` | Text Team Feed announcement; Undo for 10 minutes removes the post, not the push already sent |

For `clock_punch`, Theo checks the person's punches, scheduled shift and meetings using `_shared/punchPlan.ts`, and shows the real clock-in time when clocking out. Only the manager's Confirm tap writes the punch. No scheduled shift is a plain warning that confirming also adds a placeholder shift; Undo removes it only when verified safe. The separate QuickPunchDialog in Schedule/Time Clock is the manager's manual quick-punch screen, not Theo.

Voice uses the same `ask_theo` lookups and the same actions as typed chat. `theo-voice` must never claim it saved something; it tells the manager to "tap ... to save".

Read-only tools also offered today: `query_task_history`, `query_checklist_items`, `query_my_chats`, `find_chats` and `read_chat` (chat reads are managers only, only chats the asking person belongs to, scoped to this store; no hiring or support chats), `query_labor_intelligence`, `query_callout_patterns`, `find_crew`, `find_shifts` and `cover_candidates`. The History tools use `_shared/fuzzyMatch.ts` for titles, items and names, with did-you-mean suggestions when no match is found. Shift managers can still ask who is working; that is a read, not an action. See `THEO_ABILITIES.md` for the full read-tool list.

Source of truth: `_shared/theoActions.ts` (`actionsFor` / `theoActionsAt`), `supabase/functions/ai-assistant/{index,cover,shifts,events,messages,punches}.ts`, `src/components/ai/theoWizard.tsx` and `supabase/functions/theo-voice/index.ts`.

- **quick_nudge** — Nudge eligible people on the clock about a checklist, task or event (manager+, incl. brand admins; voice + chat). Theo previews; the Send nudge tap sends through `quick-nudge` (via `src/lib/quickNudges.ts`), minus the sender and anyone nudged about that item in the last hour. Optional named recipients must intersect that eligible audience; unknown, off-clock and cooldown recipients never receive it. Spelling guesses are not auto-included; if no named person qualifies, Theo asks rather than falling back to everyone. Rules in `_shared/nudgePlan.ts` + `checklist_nudge_status` / `task_nudge_status` / `event_nudge_status`; log in `nudge_log`. No Undo.
- **post_announcement** — Post a text announcement to the store's Team Feed (manager+ = CREATE_TASK_ROLES; shift managers excluded; voice + chat). Theo previews (`ai-assistant/announcements.ts`: channel by name, default everyone; recipient count from `feed_channel_audience_recipients`; pay/discipline guard; subject ≤120, body ≤2000; no media/pin/badge/scheduling). The Post announcement tap re-checks against the logged preview, then saves through `src/lib/feedPosts.ts` createFeedPost (same insert + push as the feed composer). Undo for 10 minutes deletes the post; the push already went out.

## What people see after Theo acts (push taps, as of 2026-10-05)

Push-tap routing lives in `src/lib/pushRouting.ts` and its matching copy in `public/sw-push.js`. These rules also apply to pushes from the rest of the app, not just Theo.

- Theo sends a message → the recipient's push opens that DM (or the group chat for a group reply). Chats refresh when the app opens or comes back to the front, so the new message shows without force-quitting.
- Team Feed / announcement push → opens Chats, scrolled to that post with a brief highlight. Feed pushes now carry a link to the post, added in `send-push-notification`. If the post is unavailable after the refresh, the feed stays open without an error.
- Checklist pushes (overdue, monthly, training approvals) → open the dashboard only, never the checklist itself (Jordan's call).
- Exception: a manager's nudge (`quick_nudge`) about a checklist opens that checklist (`/complete/<id>`).
- A task nudge or event heads-up opens the dashboard alert card (`/?alert=<notification_id>`); its button opens the task (`/dashboard?task=<id>`) or highlights the event (`/dashboard?event=<id>`).
- Hiring: new application → Hiring page; interview reply → that applicant's hiring chat. Hiring chat messages are unchanged.
- Quick task pushes → dashboard alert card (unchanged). Schedule pushes (published / updated / shift approval / reminder) → just open or resume the app, with no deep link. Late arrival → Alerts.
- The native App Store app gets this tap routing only after its next rebuild. The home-screen web app gets it from the published web update; this source review alone does not verify what is currently published.

## Data areas (inventory excluded)

Status key: OK = Theo reads the right place. FIX = Theo reads the wrong place or does his own math. NEW = the app has it and Theo has no way to see it. "Audit" means reported by Lovable and not re-checked by Claude.

| Area | Where it shows in the app | Source of truth | What Theo reads today | Status | Correction |
|---|---|---|---|---|---|
| Sales (net, guests, avg ticket, hourly) | Dashboard Sales Summary, Today / Week / Month | `sales_cache` | `sales_cache` | OK | None. Freshness depends on the store's POS feed |
| Sales goal and pace | Sales Summary orange box (Goal, Pace) | Goal: `sales_cache` override → living → initial → projected_sales (same order as `resolveProjection`). Pace: `sales_cache.pace_adjusted_projection`, shown as max(pace, sales so far) | Goal in the same order as `resolveProjection` (confirmed); pace from `pace_adjusted_projection` with the dashboard's ahead/on track/behind thresholds; week pace = past actuals + today's pace + remaining goals | FIXED | Confirm Theo's goal equals the dashboard's for the same day; if not, use the shared order |
| Comparisons (vs last week, vs last year) | Sales Summary chips and Last Year | `get_sales_comparisons` RPC (dashboard) | Used by the `query_sales` period snapshot (`readSalesPeriods`); period-vs-period tables use `compare_metrics` | DONE | See Theo Dashboards below |
| Top items (units, dollars) | Sales Summary "Top 20 Products by Sales" (net sales, highest first, no filter) | `sales_cache.product_mix` | `sales_cache.product_mix` via `query_sales`, ranked by net sales like the dashboard (top 50), each item flagged `price_zero` when it sold for $0 (free add-ons/modifiers) | OK (2026-10-02) | None. Coverage is uneven outside QU stores (audit) |
| Promo tracker (store rankings, units, dollars, P-mix per item) | Dashboard promo tracker widget (`TrackerWidget.tsx`) | `get_tracker_ranking` RPC | Nothing | NEW | Add a tool that calls `get_tracker_ranking` |
| Labor (today and past days) | Sales Summary Labor % tab, dock, schedule labor totals, reports | `get_store_labor(_location_ids, _start, _end)` via `fetchStoreLabor` (`src/hooks/useStoreLabor.ts`); today is live; checks the signed-in user's role and store access | `get_store_labor` called as the signed-in manager, for `query_labor`, `query_crew_performance` and the opening summary (labor fetched per request, outside the cached summary). `labor_cache` read only for the per-employee breakdown, matching the source `get_store_labor` used | OK (Round 1) | None. If the call is refused, Theo says he can't see labor; no `labor_cache` fallback |
| Labor insights and grade | Morning brief, Time Tracking Theo line | `labor_insights` (nightly) | `labor_insights` | OK | Say "no labor data for that day" instead of 0% or grade F when the feed is missing |
| Schedule (who works when) | Schedule page, team schedule view | `scheduled_shifts` joined to `schedules`, published only | Same tables, `schedules.is_published = true` in `query_schedule` and the opening summary | OK (Round 1) | None |
| Availability and time off | Schedule page | `availability_requests` | `availability_requests`, with `pending_total`, `pending_upcoming`, `pending_past_dated` for the whole store and `showing X of Y` on the list | OK (2026-10-02) | None |
| Shift marketplace | Activity feed, marketplace | `shift_offers` | `shift_offers` | OK (status filter unverified) | Confirm Theo includes the same statuses as the feed |
| Checklist completion | Tasks > History (checklist percentages and header average) | Shared History loaders in `src/lib/taskHistory/core.ts`; byte-identical copy at `supabase/functions/_shared/taskHistory/core.ts`, enforced by `core.parity.test.ts` | `query_task_history` runs the same loaders as the signed-in user: completed/expected items and percent per checklist, plus the History header average (average of checklist percentages) | OK | None. Header average is calculated before title/person filtering |
| Tasks | Tasks > History; today's open Quick Tasks | Same History loaders for completed quick tasks, alarm slots (done/missed), and completed daily-task events; `task_nudge_status(_location_id)` for today's open quick tasks | `query_task_history` runs History loaders as the signed-in user; today's open-task add-on calls `task_nudge_status` with the admin client only after `has_location_access` passes | OK | History lists only completed work (plus missed alarm slots). Never infer "not done" from absence in History: say "not done" only for `open_quick_tasks`. Past dates: open status unknown |
| Checklist items (answer, temp, photo, who, when, missing items) | Tasks > History checklist day and its responses | `planChecklistDay` in the shared History core defines the same expected-item set and response window | `query_checklist_items`, as the signed-in user, returns item completion, answer, temperature/in-range result, photo presence, contributor/time, and missing items | OK | Same day plan as History; no separate scoring calculation |
| Punches, lateness, call-outs, crew performance | Time Tracking, labor screens | Shift pairing in `_labor_pair_shifts` | Business-day windows (Round 1). Lateness: `query_punch_patterns` returns per person per day scheduled start, first clock-in, minutes late and a `late` flag (7-minute grace), plus `late_count`; the model never judges lateness. Pairing still rebuilt by hand | FIX (pairing) | Use the shared pairing. As of commit `9948aa6` (Oct 5), Time Tracking, pay-period cards and personal pay use ONE helper, `src/utils/payrollDayBucketing.ts`, that mirrors `_labor_pair_shifts` + `business_date`: split and overnight shifts are filed under each shift's clock-in business day; duplicate clock-ins within 5 minutes are ignored (a clock-in ending a break is not a duplicate). Server `payroll_hours` remains the source of truth for paid hours. Theo still groups punches by hand, by shift ID or person/business day, so it can disagree with these screens on split/overnight shifts. It is the remaining separate pairing path among those compared here, not a verified claim about every screen in the app |
| Logbook | Logbook | `logbook_entries`, `logbook_categories` | Same | OK | None |
| Tips | Tip distribution screen | `daily_tips` | `daily_tips` | OK (totals unverified) | None. 6 stores have no tips (audit) |
| Guest reviews | Ovation review card | Ovation API | Ovation API, filtered to the asked window by store-local date; returns a `summary` (window start/end, review count, average rating) the model quotes, never recounts | OK (2026-10-02) | Only stores mapped to Ovation |
| Store hours | Settings | `location_hours` | `location_hours` | OK | 15 of 18 stores have hours (audit) |
| Certifications | Employee records | `certifications` | `certifications` | OK | Cutoff date uses UTC; move to store date |
| Employee notes, catering | Employee records, catering | `employee_notes`, `catering_orders` | Same | OK but nearly empty | 5 and 7 rows (audit). Theo should not imply he has history here |
| Training library | n/a | `opus_resource_index` | `opus_resource_index` | DEAD | 0 rows; the LMS is archived (audit). `fetch_resource_content` is still offered to the model today; only `query_inventory` is filtered out of `THEO_TOOLS`. Stop offering the training tool or re-point it — still open |
| Pinned knowledge | Theo chat (Pin) | `theo_knowledge` | `theo_knowledge` | OK but stale | Newest entry Apr 9, 2026 (audit) |

### Preserved History quirks

These tools deliberately preserve the History page's existing behavior rather than silently fixing it: the monthly window uses the device-local month; missed alarm slots are stamped with the fixed `-08:00` offset; and today's close time is used for every requested date, including historical dates. The shared core and its byte-identical server copy keep these rules aligned. They are known quirks, not new date/time standards.

## What Theo cannot see yet (non-inventory)

In rough priority order for a manager's day:

1. Deposit reconciliation (deposits are logbook entries; `croo_cash_transactions` was the retired Croo Cash points ledger, not cash). Drawer and safe counts ARE readable through `query_logbook` (Drawer Count / Safe Count entries); the missing part is the cash transactions and deposit reconciliation needed for Jordan's cash-variance questions.
2. His own past briefings (`croo_ai_briefings`), so he can answer "what did you tell me this morning".
3. Promo tracker rankings (see table above).
4. Sales comparisons (see table above).
5. Temperature and food-safety logs beyond what checklists hold.
6. Team Feed posts (`announcement_posts`). Old-style announcement chats are searchable through `query_my_chats` for managers, within the same membership and store checks.
7. Coop's Toast shifts (read-only Toast punches).
8. Hiring, write-ups and reviews, payroll: leave out unless Jordan decides otherwise (privacy).

## What Theo says when data is missing

- No labor feed for the day: "I don't have labor data for [day] yet, so I'll skip labor." Never "0%" and never a grade.
- No published schedule: "There's no published schedule for that week." For managers, add how many draft shifts exist.
- No prior-period comparison for the store's POS: say the comparison isn't available for this store; do not show 0%.
- Empty tables (notes, catering, training): "I don't have anything recorded for that."
- Inventory, counts, food cost, ordering: "Inventory isn't something I can help with yet."

## Not verified

- Whether Theo's sales goal matches the dashboard's exactly.
- Tip totals against the tip screen.
- The shift-marketplace status filter.
- The labor RPCs line by line (Lovable's database access could not run them).

## Change log
- 2026-10-14: Task History tools (query_task_history with open-task add-on, query_checklist_items) share the History page logic.
- 2026-10-08: Theo can post Team Feed announcements (post_announcement), preview + tap only.
- 2026-10-07: Quick Nudge now covers tasks and events too (action renamed quick_nudge; function quick-nudge; log nudge_log).
- 2026-10-07: Quick Nudge v1 (checklists only): nudge_checklist action, dashboard nudge badge + sheet, Settings > Nudge Templates, checklist_nudge push opens the checklist.

- 2026-10-01: First version from the read-only audit. Inventory moved to `THEO_INVENTORY.md`.
- 2026-10-01: Round 1 gate corrected the labor source to get_store_labor and the time zone source to location_settings.
- 2026-10-02: Round 1 built in `ai-assistant`: store time zone and business date, business-day windows, published-only schedules, labor from `get_store_labor` as the signed-in user, inventory tool switched off.
- 2026-10-02: Pace now comes from `sales_cache.pace_adjusted_projection` (never the goal) with the dashboard's status thresholds, today and week.
- 2026-10-02: Lookup fixes from the model bake-off: local times and weekdays on every tool result, lateness flag in `query_punch_patterns`, time-off counts, a review summary for the asked window, top items in the dashboard's net-sales order with `price_zero`.
- 2026-10-05: Doc review against code (Ryan): added actions summary (incl. clock_punch build 6C), push-tap routing, 9948aa6 Time Tracking day bucketing note; training-library tool still offered; drawer/safe counts via logbook.


## Theo Dashboards (compare_metrics, Phase 2 — Dec 1, 2026)

`compare_metrics` (`supabase/functions/ai-assistant/compareTool.ts`) compares period A with period B for the current store by default, named stores/brands/organizations, or all stores in the server-discovered selector scope (maximum 25). It returns a version 2 card (`TheoCompareCard`, chat + voice) and a `spoken_summary`; version 1 history still renders.

- Metrics: net sales, gross sales, labor hours, labor % (on net), guests, average ticket, product mix (≤31 days per period, no backfill from this tool), checklist completion (Tasks > History, ≤14 days per period). Labor dollars are never in the tool output or on the card. Inventory stays parked.
- Single source of truth: `src/lib/reports/metricRegistry.ts` and `_shared/reports/metricRegistry.ts` are byte-identical, as are `periodTotals.ts`. Registry owns metric labels/units/decimals, Reports blocks, aliases/refusals/caps, store combining, labor sums and item aggregation/shares. Reports uses `reports/loaderMath.ts` and `combineSalesTotals`; parity/fixture tests compare its math with the tool. Tickets and labor percentages combine as ratios of sums, not averaged store ratios. Incomplete combined labor/sales totals are hidden rather than invented.
- Periods: day/week/month/custom, prior/364-day last year, explicit month/year or month offset, first full Mon–Sun week of a month, trailing N days/weeks, before/after a date. In-progress A aligns B to elapsed days by default (`align: full` opts out). Optional ISO `days_of_week` filters sales, labor and History days before totals. Dates are resolved per store's timezone/business date, never by the model.
- Multi-store scalar metrics are grouped with a combined header and rows ranked by A or change; the current store is highlighted. Product mix adds shares of period net and point changes, plus absolute-change movers. Checklist shift/title rows remain the existing Tasks > History rows and 14-day cap.
- Security: JWT user; `compareScope.ts` discovers active `user_locations` stores, or active stores in the assignment-anchored organization for `all_locations_enabled`, and confirms each with `has_location_access`. Tool args/body cannot widen it. Unauthorized store requests return a refusal without metrics; fuzzy brand/org ambiguity asks which. Every data read uses the user's client/RLS. Existing Scheduling Manager blended labor remains current-store only; no wage values appear in cards. No business writes or backfills.
- Save/pin: `theo_saved_comparisons` stores only the owner's title, question, pin and order (no stores/numbers); owner-only CRUD, no anon access, 20-row locked insert limit. Plain owner UUID intentionally has no managed-auth foreign key. Shared chips/management sheet in chat empty state and voice re-ask the saved question, rechecking scope and reading fresh numbers.
- Deferred (not built): day-part comparisons (needs shared hourly layer); labor % vs goal / pace to goal (not on Reports); OT hours, cash over/short and COGS % cards (need Reports loader extraction first).
