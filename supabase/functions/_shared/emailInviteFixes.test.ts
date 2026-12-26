import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { formatEmailDateForLocation, renderEmailDateLine } from './emailHeader.ts';

Deno.test('invitation templates include the shared date line', async () => {
  const src = await Deno.readTextFile(new URL('../user-service/index.ts', import.meta.url));
  assertEquals((src.match(/renderEmailDateLine\(/g) ?? []).length, 2);
  assert(src.includes('formatEmailDateForLocation'));
});

Deno.test('store date uses the store timezone and falls back when lookup fails', async () => {
  const at = new Date('2026-12-26T20:00:00Z');
  const client = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: { timezone: 'America/New_York' } }; },
      };
    },
  };
  const ny = await formatEmailDateForLocation(client, 'loc-1', at);
  assert(ny.includes('December 26, 2026'));
  const broken = { from() { throw new Error('down'); } };
  const fallback = await formatEmailDateForLocation(broken, 'loc-1', at);
  assert(fallback.includes('2026'));
  assert(renderEmailDateLine(ny).includes('croo-date'));
});

Deno.test('invitation body uses shared croo-content spacing so phones shrink the padding', async () => {
  const src = await Deno.readTextFile(new URL('../user-service/index.ts', import.meta.url));
  const blocks = src.split('html: wrapEmail(`').slice(1);
  assertEquals(blocks.length, 2);
  for (const block of blocks) {
    assert(block.includes('class="croo-content"'));
    assert(block.includes('padding:30px 32px'));
    assert(!block.includes('<td style="padding:28px 32px;">'));
  }
});
