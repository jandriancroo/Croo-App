# Direct shift offer (Pool or one person) — SCOPE + MOCKUPS

[2026-12-17 · Author: Ryan (Grok Bot)] STATUS: SCOPED, mockups only. No app code written. Branch `feat/direct-shift-offer` off `origin/main` 28675540a. Not merged, not pushed, not published.

Source: Jordan on a voice call, Dec 17 2026. Added detail from Jordan: when a manager denies or reassigns a direct offer on the employee's behalf, the result carries a clear "from a manager" flag.

Mockups: `/workspace/mockups/shift-swap-direct-offer/` (01–05 PNGs + composite).

## 1. What exists today (checked in code)

| Piece | Where | What it does today |
|---|---|---|
| Offer Up pop-up | `src/components/schedule/ShiftOfferDialog.tsx` | Title "Offer Up Shift", Position / Date / Time rows, Cancel + "Offer Up Shift". Inserts one `shift_offers` row with `status='available'`. Blocks if the shift already has an available/claimed offer ("This shift is already in the marketplace"). Opened from `MobileShiftDialog`, `MobileScheduleView`, `EditShiftDialog`. |
| Feed bar | `src/components/feed/ShiftSwapBar.tsx` in `AnnouncementFeed.tsx` (Chat page = Team Feed) | "Shift Swaps" card at the top of the feed with one slim row per offer. |
| Offer row | `src/components/feed/OpenShiftCard.tsx` | Date · time, position · offerer, status pill ("N wants it · needs approval"). **Claim** for everyone; **Assign** for manager+. After start: "Shift started" pill, no buttons. |
| Confirm sheet | `ShiftOfferConfirmDialog` in `src/components/schedule/ShiftMarketplaceDialogs.tsx` | "Claim this shift?" with the day as it will be, Cancel / Confirm (green). |
| Assign picker | `AssignShiftDialog` (same file) + `loadAssignCandidates` in `src/lib/shiftMarketplace.ts` | "Assign to…" crew list for the store, claimers first then "Everyone else", with Sixth day / Seventh day / Unavailable amber flags (warnings only). |
| Feed list | `src/hooks/useOpenShiftOffers.tsx` | Loads `available`/`claimed` offers for the current store; visible until the shift ends (store time). |
| Manager actions | RPCs `approve_shift_offer`, `assign_shift_offer`, `deny_shift_offer_claim`, `undo_shift_offer` (10-min undo) — `supabase/migrations/20261023033000_shift_marketplace_rpcs.sql` | Each is one checked database call. |
| Pushes | `_shift_offer_push()` (latest copy in `drizzle/migrations/0142_off_the_clock_notifications.sql`) → `alert_queue` → push, inbox, email | `offered`: everyone at the store, title **"Shift up for grabs"**, body *"{Owner}'s {Position} shift {Day, Mon D h:mm AM–h:mm PM} is open. Tap to claim."* `claimed`: managers, **"Shift pickup needs approval"**, *"{Claimer} wants {Owner}'s shift {when}."* Plus covered / approved / went-to-someone-else. Link `/messages` (opens the feed). |
| Tables | `shift_offers` (status `available / claimed / approved / denied / cancelled`), `shift_offer_claims` | No column for a target person today. |

Today a team member who does not want a pool shift just ignores it. There is no Deny button.

## 2. The feature in plain English

1. Employee taps **Offer Up**. The pop-up now has two choices at the top: **Pool** (everyone at the store, today's flow, preselected) or **One person** (a list of that store's employees).
2. Picking one person sends that person one notification, same style as the group one: *"Maya's Bowl shift Sat, Dec 19 10:00 AM–4:00 PM was offered to you. Tap to claim or deny."*
3. The direct offer shows as a row in the Shift Swaps bar on the feed. Only the recipient, the offerer, and managers see it (locked by Jordan Dec 17).
4. The recipient sees **Claim** (same confirm sheet as today) and **Deny** (new, direct offers only).
5. On Deny, the offerer gets a ping: *"{Name} passed on your shift {when}. Pick someone else or send it to the pool."* Their own row turns into **Pick someone else** / **Send to pool**, on the same offer, so nothing starts over.
6. On Claim, managers get the usual approval ping, which already names one person. They approve with the existing Assign/Approve flow.
7. Managers can act for the recipient: **Deny for them**, **Assign to someone else**, **Send to pool**. Anything a manager does for the recipient is labeled as a manager action ("from above").

## 3. Reused as-is

- `ShiftOfferDialog` shell (AppDialog), the shift detail rows, duplicate check.
- `ShiftSwapBar`, `OpenShiftCard` row layout, `ShiftOfferConfirmDialog`, `AssignShiftDialog`, `loadAssignCandidates` (also the source for the "One person" list, so availability / time off / sixth day flags come free).
- Claim path: team member claim → `shift_offer_claims` + status `claimed` → manager approval.
- Push pipeline: `_shift_offer_push` → `alert_queue` → push / `notification_inbox` / email, same `shift_approvals` setting, same `/messages` link.
- 10-minute undo on manager approve/assign.

## 4. Database + edge changes (Lovable later, per Dec 10 code rule)

One migration, additive:

- `shift_offers.offer_target text not null default 'pool'` (`pool` | `direct`).
- `shift_offers.offered_to_user_id uuid null` — current recipient of a direct offer.
- `shift_offers.direct_state text null` (`pending` | `declined` | `claimed`).
- `shift_offers.direct_action_by_user_id uuid null`, `direct_action_role text null` (`recipient` | `manager`) — who made the last deny/redirect, so the UI can show the manager flag.
- New table `shift_offer_direct_history` (offer_id, to_user_id, action `offered|declined|redirected|to_pool|claimed|assigned`, actor_user_id, actor_is_manager bool, created_at) so redirects keep a trail without new offer rows.
- RPCs (checked, one transaction each): `offer_shift_direct(shift_id, to_user_id)`, `decline_direct_shift_offer(offer_id)` (recipient), `redirect_direct_shift_offer(offer_id, to_user_id)` and `send_direct_shift_offer_to_pool(offer_id)` (offerer or manager+), `manager_decline_direct_shift_offer(offer_id)` (manager+).
- Read rules: a direct offer is readable by the recipient, the offerer, and manager+ at that store. Pool offers unchanged.
- Push kinds added to `_shift_offer_push`: `direct_offered` (recipient only), `direct_declined` (offerer), `direct_declined_by_manager` (offerer + recipient, says a manager declined), `direct_assigned_by_manager` (recipient, says a manager gave it to someone else), `direct_to_pool` (recipient, says it went to the pool). Pool `offered` push is skipped on insert when `offer_target='direct'`, and sent to the store when a direct offer is moved to the pool.
- Edge functions: none expected; push/email already read `alert_queue`.

## 5. App code (Ryan in git)

- `ShiftOfferDialog.tsx`: Pool / One person segmented choice; One person shows the store crew list from `loadAssignCandidates` (flags shown, not blocking); button text "Offer to pool" / "Offer to {First}".
- `useOpenShiftOffers.tsx`: carry `offer_target`, `offered_to_user_id`, `direct_state`, `direct_action_role`; filter direct offers to recipient, offerer, manager+ (server rules back this up).
- `OpenShiftCard.tsx`: direct variants — recipient: Claim + Deny; offerer: "Offered to {Name}" / "{Name} passed" with Pick someone else + Send to pool; manager: sees direct offers in all states including passed/denied ("{Name} passed"), with existing Assign plus an overflow with Deny for them / Assign to someone else / Send to pool. Pool rows unchanged (no Deny).
- New small picker reusing `AssignShiftDialog` list for "Pick someone else" (hides the offerer and anyone who already passed).
- Manager-action label: pill such as **"Declined by manager"** / **"Reassigned by manager"** on the offerer's row and in the recipient's notice, from `direct_action_role='manager'`.
- Tests: dialog choice, visibility filter, Deny only on direct, redirect reuses the row, manager flag.

## 6. Data flow

```
Offer Up → One person → offer_shift_direct → shift_offers(direct, pending) → push direct_offered to recipient
recipient Claim → existing claim → status claimed → managers' "needs approval" push (one name) → approve → covered
recipient Deny → decline_direct_shift_offer → direct_state declined → push direct_declined to offerer
offerer Pick someone else → redirect_direct_shift_offer → same row, new offered_to_user_id, pending → push to new person
offerer Send to pool → send_direct_shift_offer_to_pool → offer_target pool → normal "Shift up for grabs" push to store
manager Deny for them / Assign someone else / Send to pool → same RPCs, actor_is_manager=true → labeled result
```

## 7. Edge cases

- **Shift starts before anyone answers:** row shows "Shift started", Claim/Deny/redirect closed, same as today.
- **Recipient unavailable, on time off, or would hit a sixth/seventh day:** shown as amber warning flags in the picker and on the confirm sheet; not blocked (matches Assign today).
- **Offerer withdraws:** today there is no withdraw button in the UI, although a "cancel own offer" rule exists. Proposed: no new withdraw in this build.
- **Redirect after deny without duplicate rows:** redirect updates the same `shift_offers` row; history goes to `shift_offer_direct_history`. The existing duplicate check (available/claimed on the shift) stays.
- **Redirect to someone who already passed:** allowed but marked "Passed earlier" (question).
- **Recipient is a manager:** their Claim is instant today; keep that.
- **Manager denies for the recipient after the recipient already claimed:** not allowed; the claim is waiting for approval and the manager approves or denies the claim with today's tools.
- **Direct offer moved to pool:** recipient loses Deny; it becomes a normal pool row for everyone.
- **Old saved offers:** `offer_target` defaults to `pool`, so every existing offer behaves exactly as now.

## 8. Locked decisions (Jordan, Dec 17 2026)

1. **Visibility:** Direct offers are hidden from everyone except the person offered, the offerer, and managers.
2. **On deny:** The ping goes to the offerer only, not managers. Managers still see the shift card in Chat in a passed/denied state.

## 9. Don't touch

Punch clock, kiosk, tablets, pool offer flow and its push text, drawer counts, dashboard.
