import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  fetchStoreLabor,
  keepLaborNumbersWhenPresent,
  loadWeekLabor,
  parseStoreLabor,
  resolveLabor,
  sumLaborCache,
} from './dailyPulseLabor.ts';
import { decideLaborBox, NO_LABOR_COLLECTED } from './dailyPulseLaborBadge.ts';

// Fake service-role client: answers _store_labor per date.
function fakeClient(byDate: Record<string, { hours: unknown; cost: unknown } | 'error' | 'throw'>) {
  const calls: any[] = [];
  return {
    calls,
    rpc(name: string, args: any) {
      calls.push({ name, args });
      const v = byDate[args._date];
      if (v === 'throw') return Promise.reject(new Error('boom'));
      if (v === 'error' || v === undefined) return Promise.resolve({ data: null, error: { message: 'rpc down' } });
      return Promise.resolve({ data: [{ source: 'punch_clock', hours: v.hours, cost: v.cost, net_sales: null, labor_pct: null, is_live: false, as_of: null }], error: null });
    },
  };
}

const LOC = 'loc-1';

Deno.test('parseStoreLabor: table row, numeric strings, null hours/cost, failures', () => {
  assertEquals(parseStoreLabor([{ hours: '15.32', cost: '182.70' }], null), { hours: 15.32, cost: 182.7 });
  assertEquals(parseStoreLabor({ hours: 1, cost: 2 }, null), { hours: 1, cost: 2 });
  assertEquals(parseStoreLabor([{ hours: null, cost: null }], null), { hours: 0, cost: 0 });
  assertEquals(parseStoreLabor([{ hours: 1, cost: 2 }], { message: 'x' }), null);
  assertEquals(parseStoreLabor([], null), null);
  assertEquals(parseStoreLabor(null, null), null);
  assertEquals(parseStoreLabor([{ foo: 1 }], null), null);
});

Deno.test('fetchStoreLabor calls _store_labor with exact param names and _live false', async () => {
  const c = fakeClient({ '2026-12-24': { hours: 15.32, cost: 182.7 } });
  const r = await fetchStoreLabor(c, LOC, '2026-12-24');
  assertEquals(r, { hours: 15.32, cost: 182.7 });
  assertEquals(c.calls, [{ name: '_store_labor', args: { _location_id: LOC, _date: '2026-12-24', _live: false } }]);
});

Deno.test('fetchStoreLabor returns null on error or throw (no crash)', async () => {
  assertEquals(await fetchStoreLabor(fakeClient({ '2026-12-24': 'error' }), LOC, '2026-12-24'), null);
  assertEquals(await fetchStoreLabor(fakeClient({ '2026-12-24': 'throw' }), LOC, '2026-12-24'), null);
});

Deno.test('salaried-only day (Sewell 12/24): cache 15.32h / $0, server 15.32h / $182.70 -> $182.70, no empty message', async () => {
  const cache = [{ source: 'punch_clock', labor_hours: 15.32, labor_cost: 0 }];
  const server = await fetchStoreLabor(fakeClient({ '2026-12-24': { hours: '15.32', cost: '182.70' } }), LOC, '2026-12-24');
  const labor = resolveLabor(server, cache);
  assertEquals(labor, { hours: 15.32, cost: 182.7, via: 'server' });
  const box = decideLaborBox({ rows: cache, configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false });
  assertEquals(box.emptyMessage, null);
  assertEquals(keepLaborNumbersWhenPresent(box, labor).emptyMessage, null);
  assertEquals(Math.round(labor.cost), 183);
});

Deno.test('salary-only day with empty labor_cache: server cost > 0 clears the empty-labor message, badge kept', () => {
  const cache: any[] = [];
  const labor = resolveLabor({ hours: 0, cost: 182.7 }, cache);
  const box = decideLaborBox({ rows: cache, configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false });
  assertEquals(box.emptyMessage, NO_LABOR_COLLECTED);
  const after = keepLaborNumbersWhenPresent(box, labor);
  assertEquals(after.emptyMessage, null);
  assertEquals(after.badge, box.badge);
});

Deno.test('mixed hourly + salaried day (Mullica Hill 12/24): cache 17.05h / $289.83, server 17.05h / $472.53 -> $472.53', async () => {
  const cache = [{ source: 'punch_clock', labor_hours: 17.05, labor_cost: 289.83 }];
  const server = await fetchStoreLabor(fakeClient({ '2026-12-24': { hours: 17.05, cost: 472.53 } }), LOC, '2026-12-24');
  assertEquals(resolveLabor(server, cache), { hours: 17.05, cost: 472.53, via: 'server' });
});

Deno.test('hourly-only store: server equals cache, unchanged', async () => {
  const cache = [{ source: 'punch_clock', labor_hours: 17.05, labor_cost: 289.83 }];
  const server = await fetchStoreLabor(fakeClient({ '2026-12-24': { hours: 17.05, cost: 289.83 } }), LOC, '2026-12-24');
  const labor = resolveLabor(server, cache);
  assertEquals(labor.hours, sumLaborCache(cache).hours);
  assertEquals(labor.cost, sumLaborCache(cache).cost);
});

Deno.test('truly empty store: 0 / 0 keeps existing empty-labor wording and badge', () => {
  const cache: any[] = [];
  const labor = resolveLabor({ hours: 0, cost: 0 }, cache);
  assertEquals(labor.hours, 0);
  assertEquals(labor.cost, 0);
  const withPlugin = decideLaborBox({ rows: cache, configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false });
  assertEquals(keepLaborNumbersWhenPresent(withPlugin, labor), withPlugin);
  assertEquals(keepLaborNumbersWhenPresent(withPlugin, labor).emptyMessage, NO_LABOR_COLLECTED);
  const noPlugin = decideLaborBox({ rows: cache, configuredSource: 'punch_clock', usesTimeTracking: false, isClosedDay: false });
  assertEquals(keepLaborNumbersWhenPresent(noPlugin, labor), noPlugin);
});

Deno.test('RPC failure falls back to the labor_cache sum (old behavior)', async () => {
  const cache = [{ source: 'punch_clock', labor_hours: 17.05, labor_cost: 289.83 }];
  const server = await fetchStoreLabor(fakeClient({ '2026-12-24': 'error' }), LOC, '2026-12-24');
  assertEquals(resolveLabor(server, cache), { hours: 17.05, cost: 289.83, via: 'labor_cache' });
  assertEquals(resolveLabor(null, null), { hours: 0, cost: 0, via: 'labor_cache' });
});

const WEEK = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];

Deno.test('weekly summary sums _store_labor across 7 days including salaried days', async () => {
  const c = fakeClient({
    '2026-12-21': { hours: 20, cost: 300 },
    '2026-12-22': { hours: 18, cost: 280 },
    '2026-12-23': { hours: 22, cost: 330 },
    '2026-12-24': { hours: 15.32, cost: 182.7 }, // Sewell salaried-only
    '2026-12-25': { hours: 0, cost: 0 },
    '2026-12-26': { hours: 17.05, cost: 472.53 }, // mixed
    '2026-12-27': { hours: null, cost: null },
  });
  const cache = [{ labor_date: '2026-12-24', labor_hours: 15.32, labor_cost: 0 }];
  const wk = await loadWeekLabor(c, LOC, WEEK, cache);
  assertEquals(c.calls.length, 7);
  assertEquals(c.calls.every((x) => x.name === '_store_labor' && x.args._live === false && x.args._location_id === LOC), true);
  assertEquals(wk.fallbackDates, []);
  assertEquals(Math.round(wk.cost * 100) / 100, 1565.23);
  assertEquals(Math.round(wk.hours * 100) / 100, 92.37);
  assertEquals(wk.byDate['2026-12-24'], { hours: 15.32, cost: 182.7 });
  assertEquals(wk.byDate['2026-12-26'], { hours: 17.05, cost: 472.53 });
  assertEquals(wk.byDate['2026-12-27'], undefined); // no cache row, no labor: table still shows "—"
  assertEquals(wk.byDate['2026-12-25'], undefined);
});

Deno.test('weekly summary: one failed day falls back to that day\'s labor_cache rows only', async () => {
  const c = fakeClient({
    '2026-12-21': { hours: 20, cost: 300 },
    '2026-12-22': 'error',
    '2026-12-23': { hours: 22, cost: 330 },
    '2026-12-24': 'throw',
    '2026-12-25': { hours: 0, cost: 0 },
    '2026-12-26': { hours: 10, cost: 150 },
    '2026-12-27': { hours: 10, cost: 150 },
  });
  const cache = [
    { labor_date: '2026-12-22', labor_hours: 5, labor_cost: 75 },
    { labor_date: '2026-12-22', labor_hours: 1, labor_cost: 15 },
    { labor_date: '2026-12-24', labor_hours: 15.32, labor_cost: 0 },
    { labor_date: '2026-12-21', labor_hours: 99, labor_cost: 999 },
  ];
  const wk = await loadWeekLabor(c, LOC, WEEK, cache);
  assertEquals(wk.fallbackDates, ['2026-12-22', '2026-12-24']);
  assertEquals(wk.byDate['2026-12-22'], { hours: 6, cost: 90 });
  assertEquals(wk.byDate['2026-12-24'], { hours: 15.32, cost: 0 });
  assertEquals(wk.byDate['2026-12-21'], { hours: 20, cost: 300 });
  assertEquals(Math.round(wk.cost * 100) / 100, 1020);
});

Deno.test('weekly per-day map: salary-only day with no labor_cache row is included; zero cache row keeps 0.0%', async () => {
  const c = fakeClient({
    '2026-12-21': { hours: 0, cost: 182.7 },
    '2026-12-22': { hours: 0, cost: 0 },
    '2026-12-23': { hours: 0, cost: 0 },
    '2026-12-24': { hours: 0, cost: 0 },
    '2026-12-25': { hours: 0, cost: 0 },
    '2026-12-26': { hours: 0, cost: 0 },
    '2026-12-27': { hours: 0, cost: 0 },
  });
  const wk = await loadWeekLabor(c, LOC, WEEK, [{ labor_date: '2026-12-22', labor_hours: 0, labor_cost: 0 }]);
  assertEquals(wk.byDate['2026-12-21'], { hours: 0, cost: 182.7 });
  assertEquals(wk.byDate['2026-12-22'], { hours: 0, cost: 0 });
  assertEquals(wk.byDate['2026-12-23'], undefined);
});
