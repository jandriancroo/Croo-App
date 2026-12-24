import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  inHoldWindow,
  laborBackfillFinished,
  pacificClock,
  shouldHoldDailyPulse,
} from './dailyPulseLaborHold.ts';

// December is PST (UTC-8): 3:13 AM PT = 11:13 UTC.
const pt = (hhmm: string, day = '24') => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, Number(day), h + 8, m));
};

function fakeClient(rows: any[] | null, error: any = null, calls: any[] = []) {
  return {
    from(table: string) {
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => { calls.push([table, k, v]); return q; },
        then: (resolve: any) => resolve({ data: rows, error }),
      };
      return q;
    },
  };
}

Deno.test('pacificClock gives PT minutes and yesterday PT date', () => {
  assertEquals(pacificClock(pt('03:13')), { minutes: 193, yesterday: '2026-12-23' });
  // 07:30 UTC Dec 24 = 11:30 PM PT Dec 23, so yesterday PT is Dec 22
  assertEquals(pacificClock(new Date('2026-12-24T07:30:00Z')).yesterday, '2026-12-22');
});

Deno.test('hold window is 3:05 to 3:43 AM PT', () => {
  assertEquals(inHoldWindow(pt('03:04')), false);
  assertEquals(inHoldWindow(pt('03:05')), true);
  assertEquals(inHoldWindow(pt('03:13')), true);
  assertEquals(inHoldWindow(pt('03:28')), true);
  assertEquals(inHoldWindow(pt('03:42')), true);
  assertEquals(inHoldWindow(pt('03:43')), false);
  assertEquals(inHoldWindow(pt('03:58')), false);
  assertEquals(inHoldWindow(pt('12:13')), false);
});

Deno.test('hold window handles PDT too', () => {
  // July is PDT (UTC-7): 3:13 AM PT = 10:13 UTC
  assertEquals(inHoldWindow(new Date('2026-07-15T10:13:00Z')), true);
  assertEquals(inHoldWindow(new Date('2026-07-15T10:43:00Z')), false);
});

Deno.test('laborBackfillFinished', () => {
  assertEquals(laborBackfillFinished([]), false);
  assertEquals(laborBackfillFinished(null), false);
  assertEquals(laborBackfillFinished([{ status: 'done', retry_count: 0 }]), true);
  assertEquals(laborBackfillFinished([{ status: 'done', retry_count: 0 }, { status: 'pending', retry_count: 0 }]), false);
  assertEquals(laborBackfillFinished([{ status: 'processing', retry_count: 0 }]), false);
  assertEquals(laborBackfillFinished([{ status: 'error', retry_count: 1 }]), false);
  assertEquals(laborBackfillFinished([{ status: 'error', retry_count: 3 }]), true);
  assertEquals(laborBackfillFinished([{ status: 'done', retry_count: 0 }, { status: 'error', retry_count: 3 }]), true);
});

Deno.test('holds at 3:13 while backfill rows are unfinished', async () => {
  const calls: any[] = [];
  const hold = await shouldHoldDailyPulse(fakeClient([{ status: 'done', retry_count: 0 }, { status: 'pending', retry_count: 0 }], null, calls), pt('03:13'));
  assertEquals(hold, true);
  assertEquals(calls, [['maintenance_queue', 'task_type', 'backfill_labor'], ['maintenance_queue', 'target_date', '2026-12-23']]);
});

Deno.test('holds at 3:13 when backfill not queued yet', async () => {
  assertEquals(await shouldHoldDailyPulse(fakeClient([]), pt('03:13')), true);
});

Deno.test('does not hold once backfill finished', async () => {
  assertEquals(await shouldHoldDailyPulse(fakeClient([{ status: 'done', retry_count: 0 }]), pt('03:13')), false);
  assertEquals(await shouldHoldDailyPulse(fakeClient([{ status: 'done', retry_count: 0 }]), pt('03:28')), false);
});

Deno.test('cutoff: never holds from 3:43 AM PT even if backfill unfinished', async () => {
  assertEquals(await shouldHoldDailyPulse(fakeClient([{ status: 'pending', retry_count: 0 }]), pt('03:43')), false);
  assertEquals(await shouldHoldDailyPulse(fakeClient([]), pt('03:58')), false);
  assertEquals(await shouldHoldDailyPulse(fakeClient(null, { message: 'boom' }), pt('03:43')), false);
});

Deno.test('lookup error holds only until cutoff', async () => {
  assertEquals(await shouldHoldDailyPulse(fakeClient(null, { message: 'boom' }), pt('03:13')), true);
});

Deno.test('outside nightly window never queries or holds', async () => {
  const calls: any[] = [];
  assertEquals(await shouldHoldDailyPulse(fakeClient([{ status: 'pending', retry_count: 0 }], null, calls), pt('10:13')), false);
  assertEquals(calls.length, 0);
});
