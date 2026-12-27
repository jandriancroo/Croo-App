# Offline Punch Queue (Part 3b) — Safety Plan

_Sun Dec 27, 2026 (PT) · Author: Ryan (Grok Bot, CTO for Jordan / CrooHQ) · Branch: `feat/offline-punch-queue` (base `origin/main` @ `3cb468bbe`)_

## 1. Exact Scope — What Changes and What Does Not

### What changes
- **New module `src/lib/offlinePunchQueue.ts`**: persistent `localStorage` FIFO queue (`croo_offline_punch_queue_v1`), dead-letter list (`croo_offline_punch_failed_v1`), single-flight FIFO replay (`flushOfflinePunchQueue`), local-state merge (`mergeLastPunchWithQueue`), and instant kill switch (`OFFLINE_PUNCH_QUEUE_DEFAULT_ENABLED` + `croo_offline_punch_queue_disabled`).
- **`src/pages/PunchClock.tsx`**:
  - Generates the per-tap UUID (`newPunchId()`) before calling `insertPunchOnce` so the online attempt and any offline fallback share the exact same `id`.
  - When `navigator.onLine === false` (and kill switch is on and tablet is not revoked), queues immediately instead of blocking 24s+ waiting for timeout.
  - When an online attempt fails with a transient network/timeout/5xx error (`isQueueablePunchError`), queues that exact row with its original `punch_time` and UUID.
  - Flushes queued punches strictly in FIFO order on `online`, `focus`, `visibilitychange`, mount, and a 15-second interval while online.
  - Merges unsynced queued punches with server `lastPunch` in `checkLastPunch` / `punchStateRefusal` so the employee's screen reflects offline taps immediately.
  - Falls back to cached `todayShift` / `currentUserRole` if offline during clock-in shift check or clock-out role check.
  - Guards Universal Update reload while a flush is actively in flight (`isOfflinePunchQueueFlushing()`).
  - Renders a small floating status pill (`data-testid="offline-punch-status"`) **only** when offline, syncing, or `queuedPunchCount > 0`. Completely hidden during normal online operation.

### What does NOT change
- **`src/lib/punchTapGuard.ts`**: untouched. Double-tap lock, 15s safety release, state checks, and `insertPunchOnce` online retry behavior are identical.
- **PIN lookup & pairing**: untouched. `punch_clock_device_lookup_pin`, 6-digit keypad, wrong-PIN lockouts, device pairing, and revoked-tablet exit (`isPairingDead()`) behave identically. **Zero PINs, tokens, or credentials are stored or logged** — `sanitizeOfflinePunchRow` strips all fields except `id`, `user_id`, `shift_id`, `punch_type`, `punch_time`, `location_id`, `created_by`, and optional `notes`.
- **Database schema, triggers, RLS policies, and edge functions**: **zero migrations, zero edge function changes.**
- **Existing punches & pay math**: untouched. Replayed punches arrive as standard `time_punches` inserts with their original `punch_time`.

## 2. Readers & Writers Audit

Checked all punch readers and writers across `src/`, `drizzle/migrations/`, `supabase/migrations/`, and `supabase/functions/`:
- **`resolve_or_create_shift_id()` (BEFORE INSERT trigger on `time_punches`)**: reads `NEW.punch_time` (not `now()`) and inherits the open `clock_in`'s `shift_id` where `tp.punch_time <= NEW.punch_time` within 24h. Strict FIFO replay guarantees `clock_in` lands before `break_start` / `break_end` / `clock_out`, so shift continuity across offline stretches and overnight shifts works automatically.
- **`time_punches_pkey` (UUID primary key)**: accepts client-generated UUIDs. On replay of a punch whose original request landed with a dropped reply, PostgreSQL returns `23505` on `time_punches_pkey`. `flushOfflinePunchQueue` recognizes `isAlreadySavedError` as already saved and removes the item from the queue — zero duplicates.
- **`trg_zz_time_punch_history_*` (migration `0141`)**: audit triggers fire cleanly on standard inserts.
- **Pay / labor / UI readers** (`src/lib/punches.ts`, `src/utils/liveLabor.ts`, `PayrollReview`, `EditPunchDialog`, `supabase/functions/_shared/punchLabor.ts`, `onClock.ts`, `auto-punch-out`, `delete-time-punches`): all read standard `time_punches` rows keyed by `punch_time` and `shift_id`; no schema or contract changes.

## 3. Failure Modes & Safeguards

1. **Duplicate punches on dropped reply**: Same UUID `id` used on initial attempt and queued replay; `23505 time_punches_pkey` treated as saved on replay.
2. **Concurrent flush race**: Module-level single-flight promise (`inFlightFlush`) ensures only one flush runs at a time.
3. **New punch enqueued mid-flush**: Queue is re-read fresh from `localStorage` before each removal/update so newly tapped punches are never overwritten.
4. **Out-of-order replay**: On any transient error, flush stops immediately at the head item instead of skipping ahead.
5. **Poison pill row**: Permanent PostgreSQL constraint/validation errors (`22xxx`, `23xxx` other than `23505 time_punches_pkey`, `42xxx`) move the head item to `croo_offline_punch_failed_v1` so other employees' punches are never blocked.
6. **Revoked tablet**: `isPairingDead()` blocks both queuing and flushing; existing revoked-tablet exit flow runs unchanged.
7. **Corrupted `localStorage` / quota exceeded**: All reads/writes wrapped in `try/catch`; corrupted JSON degrades safely to `[]`.

## 4. Fast Disable & Undo Steps

1. **Instant per-tablet disable (no deploy, <5 seconds)**:
   - In tablet browser DevTools / console: `localStorage.setItem('croo_offline_punch_queue_disabled', 'true')` and reload.
   - Immediately reverts that tablet to pre-Part-3b behavior (no queuing on failure, no auto-flush).
2. **Fleet-wide disable (1-line code flip)**:
   - Set `OFFLINE_PUNCH_QUEUE_DEFAULT_ENABLED = false` in `src/lib/offlinePunchQueue.ts`, merge to `main`, and publish.
3. **Full code revert**:
   - `git revert` the branch merge commit on `main` and publish via Lovable.
   - **No database migration or edge function rollback required.**

## 5. Test Record

- **Automated unit & wiring tests (Vitest)**:
  - `src/lib/offlinePunchQueue.test.ts` (11 tests): FIFO storage, original `punch_time`, UUID dedupe, zero-PIN sanitization, FIFO replay, `23505 time_punches_pkey` duplicate prevention, transient stop/resume, single-flight concurrency guard, dead-letter isolation for permanent DB errors, kill switch toggle, `mergeLastPunchWithQueue`, error classification, corrupted storage fallback.
  - `src/pages/PunchClock.offlineQueue.test.tsx` (5 tests): `PunchClock.tsx` wiring invariants.
  - Regression suites: `punchTapGuard.test.ts` (18), `PunchClock.sixDigitKeypad.test.tsx` (5), `PunchClockErrorBoundary.test.tsx`, and all `ShiftSummaryCard.*.test.tsx` suites.
  - `npx tsc --noEmit`: 0 errors. `npm run build`: green.
- **Tablet-size browser tests (Playwright + Chrome, 1024x768 iPad landscape, mocked Misty Ln test store, 0 live DB writes, 0 staff alerts)**:
  1. Normal online Clock In saved immediately with UUID; status pill hidden.
  2. Going offline shows amber status pill; End Shift queues in `localStorage` with original `punch_time` and UUID; zero PINs in `localStorage`.
  3. Multiple offline punches queued in FIFO order with original timestamps.
  4. Reconnecting flushes queued punches in strict FIFO order with exact original `punch_time` values; queue empties and status pill disappears.
  5. Dropped-reply duplicate test: server saves row then drops reply -> client queues same UUID -> reconnect replays -> server returns `409 / 23505 time_punches_pkey` -> client clears queue -> server has 1 row, 0 duplicates.
- **Physical paired tablet test**: **NOT performed** (honest record). Per Jordan's Dec 26, 2026 instruction, overnight releases are not held for a physical tablet test as long as automated tests pass; real-world confirmation is the first morning employee punch after the after-close release.

## 6. Release Plan

- **Held for next after-close window: 1:00 AM PT Mon Dec 28, 2026** (not merged, not published today because the Dec 27 6:30 AM PT cutoff passed).
- Right before the 1:00 AM PT Dec 28 ship: ping Andy once for any small security piggyback fix, merge `feat/offline-punch-queue` to `main`, publish to `croohq.com` via Lovable Publish, and verify live bundle hash.
