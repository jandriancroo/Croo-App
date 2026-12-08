import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handleAutoSchedule } from './index.ts';

// In-memory query stubs only. Never invoke the live service or create shifts.
const request = () => new Request('https://fixture.invalid', { method: 'POST', body: JSON.stringify({ location_id: 'sandbox', week_start: '2026-12-07' }) });
function fixture(rows: { user_id: string; location_id: string; show_on_schedule: boolean }[]) {
  let selectedIds: string[] = [];
  return {
    ids: () => selectedIds,
    from(table: string) {
      if (table === 'profiles') return { select: () => ({ in: (_key: string, ids: string[]) => {
        selectedIds = ids;
        throw new Error('stop before generation');
      } }) };
      if (table !== 'user_locations') throw new Error('Unexpected data path');
      const filters: Record<string, unknown> = {};
      const q: any = { select: () => q, eq: (key: string, value: unknown) => { filters[key] = value; return q; },
        then: (resolve: any) => resolve({ data: rows.filter(row => Object.entries(filters).every(([key, value]) => row[key as keyof typeof row] === value)), error: null }) };
      return q;
    },
  };
}
Deno.test('auto-schedule excludes assigned stores with On Schedule off', async () => {
  const db = fixture([{ user_id: 'off', location_id: 'sandbox', show_on_schedule: false }]);
  const response = await handleAutoSchedule(request(), db);
  assertEquals((await response.json()).employeeCount, 0);
  assertEquals(db.ids(), []);
});
Deno.test('auto-schedule roster includes only assigned, On Schedule true users at this store', async () => {
  const db = fixture([
    { user_id: 'on', location_id: 'sandbox', show_on_schedule: true },
    { user_id: 'off', location_id: 'sandbox', show_on_schedule: false },
    { user_id: 'elsewhere', location_id: 'other', show_on_schedule: true },
  ]);
  await assertRejects(() => handleAutoSchedule(request(), db), Error, 'stop before generation');
  assertEquals(db.ids(), ['on']);
});