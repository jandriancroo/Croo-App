import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isDemoOrgSlug, isDemoPulseLocation } from './demoPulseSkip.ts';

Deno.test('isDemoOrgSlug matches only demo- slugs', () => {
  assertEquals(isDemoOrgSlug('demo-playa-bowls-south-jersey'), true);
  assertEquals(isDemoOrgSlug(' Demo-Playa-Bowls-San-Antonio '), true);
  assertEquals(isDemoOrgSlug('playa-bowls'), false);
  assertEquals(isDemoOrgSlug('lite-qa-org'), false);
  assertEquals(isDemoOrgSlug('demo'), false);
  assertEquals(isDemoOrgSlug(null), false);
});

function fakeClient(rows: Record<string, any[]>, fail = false) {
  return {
    from(table: string) {
      let filtered = [...(rows[table] ?? [])];
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => { filtered = filtered.filter((r) => r[k] === v); return q; },
        maybeSingle: () => Promise.resolve(fail ? { data: null, error: { message: 'boom' } } : { data: filtered[0] ?? null, error: null }),
      };
      return q;
    },
  };
}

const rows = {
  locations: [
    { id: 'demo1', organization_id: 'orgDemo' },
    { id: 'real1', organization_id: 'orgReal' },
    { id: 'misty', organization_id: 'orgSubs' },
  ],
  organizations: [
    { id: 'orgDemo', slug: 'demo-playa-bowls-south-jersey' },
    { id: 'orgReal', slug: 'blaze-pizza-llc' },
    { id: 'orgSubs', slug: 'croo-subs-llc' },
  ],
};

Deno.test('demo location is skipped', async () => {
  assertEquals(await isDemoPulseLocation(fakeClient(rows), 'demo1'), true);
});
Deno.test('real stores are not skipped', async () => {
  assertEquals(await isDemoPulseLocation(fakeClient(rows), 'real1'), false);
  assertEquals(await isDemoPulseLocation(fakeClient(rows), 'misty'), false);
});
Deno.test('fails open on lookup error or unknown location', async () => {
  assertEquals(await isDemoPulseLocation(fakeClient(rows, true), 'demo1'), false);
  assertEquals(await isDemoPulseLocation(fakeClient(rows), 'nope'), false);
  assertEquals(await isDemoPulseLocation(fakeClient(rows), null), false);
});

import { pushDemoCheckLocationId } from './demoPulseSkip.ts';

const LOC = 'aaaaaaaa-0000-0000-0000-000000000001';
const OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';

Deno.test('pushDemoCheckLocationId prefers the resolved location', () => {
  assertEquals(pushDemoCheckLocationId(LOC, { location_id: OTHER, data: { location_id: OTHER } }), LOC);
});
Deno.test('pushDemoCheckLocationId falls back to payload fields', () => {
  assertEquals(pushDemoCheckLocationId(undefined, { locationId: LOC }), LOC);
  assertEquals(pushDemoCheckLocationId(undefined, { data: { location_id: LOC } }), LOC);
  assertEquals(pushDemoCheckLocationId(null, { data: { locationId: LOC } }), LOC);
});
Deno.test('pushDemoCheckLocationId ignores missing or invalid values', () => {
  assertEquals(pushDemoCheckLocationId(undefined, {}), null);
  assertEquals(pushDemoCheckLocationId('none', { data: { location_id: 42 } }), null);
  assertEquals(pushDemoCheckLocationId(undefined, { data: 'x' }), null);
  assertEquals(pushDemoCheckLocationId(undefined, null), null);
});
