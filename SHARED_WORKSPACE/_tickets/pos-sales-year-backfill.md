<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.
Convention: dated + attributed entries, STATUS on each item, newest at top, never delete.
-->

# POS sales year load (auto 366-day backfill + POS card progress)

## [2026-12-04 · Author: Lovable] STATUS: DONE (not published)
- Connecting QuBeyond, Clover or Aloha (new, or switched back on) queues a 366-day sales load automatically. Toast, PFG, Produce Alliance, Ovation are never queued.
- Queue processor loads 7 days per batch, saves progress + a resume cursor on the store's POS connection, and retries with 2/4-minute backoff (max 3). After the cap the card says "Needs attention" in plain words and auto-queueing stops until Re-run.
- The existing every-minute queue run now sweeps stuck jobs (~15 min) and requeues stalled loads from the cursor. No new cron.
- POS cards: Sync Today / Sync Yesterday / Sync Sales / Sync yesterday buttons replaced by "X of 366 days loaded" + state + Re-run (manager+, store access). Toast shows days found in sales history and a note that the robot loads it.
- Signed-in users can no longer write the job list directly. Nothing was queued for already-connected stores or Mullica Hill.
- Test plan: Jordan connects Clover at Mullica Hill and watches the Clover card.
