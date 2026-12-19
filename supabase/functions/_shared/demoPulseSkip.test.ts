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
