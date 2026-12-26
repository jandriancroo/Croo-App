import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { CROO_EMAIL_LOGO, resolveEmailBrandForUser } from './emailHeader.ts';

function client(tables: Record<string, any[]>) {
  return {
    from(table: string) {
      const rows = tables[table] ?? [];
      const filters: Array<(row: any) => boolean> = [];
      const api: any = {
        select() { return api; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return api; },
        ilike(col: string, val: string) { filters.push((r) => String(r[col] ?? '').toLowerCase() === String(val).toLowerCase()); return api; },
        in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return api; },
        limit() { return api; },
        async maybeSingle() {
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          return { data: hit[0] ?? null };
        },
        then(resolve: any, reject: any) {
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: hit }).then(resolve, reject);
        },
      };
      return api;
    },
  };
}

const brandLogo = 'https://cdn.example.com/playa.png';

Deno.test('one brand across a user stores uses that brand', async () => {
  const db = client({
    user_locations: [{ user_id: 'u1', location_id: 'l1' }, { user_id: 'u1', location_id: 'l2' }],
    locations: [
      { id: 'l1', name: 'Georgetown', brand_id: 'b1', organization_id: 'o1' },
      { id: 'l2', name: 'Other Playa', brand_id: 'b1', organization_id: 'o1' },
    ],
    organizations: [{ id: 'o1', name: 'Playa', brand_id: 'b1', logo_url: null, brand_name: 'Playa Bowls' }],
    brands: [{ id: 'b1', name: 'Playa Bowls', logo_url: brandLogo }],
  });
  const brand = await resolveEmailBrandForUser(db, { userId: 'u1' });
  assertEquals(brand.logoUrl, brandLogo);
  assertEquals(brand.source, 'brand');
  assertEquals(brand.location, '');
});

Deno.test('multiple brands keep CrooHQ', async () => {
  const db = client({
    user_locations: [{ user_id: 'u1', location_id: 'l1' }, { user_id: 'u1', location_id: 'l2' }],
    locations: [
      { id: 'l1', name: 'Georgetown', brand_id: 'b1', organization_id: 'o1' },
      { id: 'l2', name: 'Hayward', brand_id: 'b2', organization_id: 'o2' },
    ],
    organizations: [
      { id: 'o1', brand_id: 'b1' },
      { id: 'o2', brand_id: 'b2' },
    ],
    brands: [
      { id: 'b1', name: 'Playa Bowls', logo_url: brandLogo },
      { id: 'b2', name: "Coop's Pizza", logo_url: 'https://cdn.example.com/coop.png' },
    ],
  });
  const brand = await resolveEmailBrandForUser(db, { userId: 'u1' });
  assertEquals(brand.source, 'croo');
  assertEquals(brand.logoUrl, CROO_EMAIL_LOGO);
});

Deno.test('brand lookup failure returns CrooHQ', async () => {
  const db = { from() { throw new Error('down'); } };
  const brand = await resolveEmailBrandForUser(db, { userId: 'u1' });
  assertEquals(brand.source, 'croo');
});

Deno.test('signed notices and billing pass the store id', async () => {
  const writeup = await Deno.readTextFile(new URL('../../../src/components/logbook/WriteUpSignatureView.tsx', import.meta.url));
  const review = await Deno.readTextFile(new URL('../../../src/components/logbook/PerformanceReviewSignatureView.tsx', import.meta.url));
  const billing = await Deno.readTextFile(new URL('../initiate-billing/index.ts', import.meta.url));
  const sub = await Deno.readTextFile(new URL('../check-subscription/index.ts', import.meta.url));
  assert(writeup.includes('location_id: writeUp.location_id'));
  assert(review.includes('location_id: review.location_id'));
  assert(billing.includes('location_id,'));
  assert(sub.includes('location_id: locId'));
});

Deno.test('toast, auth, and support use store branding; intake stays unchanged', async () => {
  const toast = await Deno.readTextFile(new URL('../toast-session-check/index.ts', import.meta.url));
  const auth = await Deno.readTextFile(new URL('../auth-email-hook/index.ts', import.meta.url));
  const support = await Deno.readTextFile(new URL('../support-email-service/index.ts', import.meta.url));
  const intake = await Deno.readTextFile(new URL('../intake-questionnaire/index.ts', import.meta.url));
  assert(toast.includes('resolveEmailLogo(supabase, { locationId: HAYWARD_LOCATION_ID })'));
  assert(auth.includes('resolveEmailBrandForUser'));
  assert(support.includes('resolveEmailBrandForUser(supabase, { userId: ticket.user_id })'));
  assert(!intake.includes('resolveEmailLogo'));
  assert(!intake.includes('resolveEmailBrandForUser'));
});
