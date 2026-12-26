import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { CROO_EMAIL_LOGO, escapeEmailTextWithBreaks, renderEmailDateLine, renderEmailFooter, renderEmailHeader, wrapEmail } from './emailHeader.ts';

Deno.test('unified header: logo left, title center, location right, equal side columns', () => {
  const h = renderEmailHeader({ title: 'Daily Pulse', logoUrl: 'https://cdn.example.com/brand.png', alt: 'Playa Bowls', location: 'Georgetown' });
  const logo = h.indexOf('brand.png');
  const title = h.indexOf('>Daily Pulse<');
  const loc = h.indexOf('>Georgetown<');
  assert(logo > 0 && logo < title && title < loc);
  assert(h.includes('width="27%" align="left"'));
  assert(h.includes('width="46%" align="center"'));
  assert(h.includes('width="27%" align="right"'));
  assertEquals((h.match(/vertical-align:middle/g) ?? []).length, 3);
  assert(h.includes('background-color:#3a8c9b'));
});

Deno.test('unified header: long location wraps and stays right aligned, never under the logo', () => {
  const h = renderEmailHeader({ title: 'Daily Pulse', location: 'Mullica Hill' });
  assert(h.includes("overflow-wrap:break-word"));
  const right = h.slice(h.indexOf('align="right" style="width:27%'));
  assert(right.includes('Mullica Hill'));
  assert(!h.includes('<br'));
});

Deno.test('unified header: no location leaves right cell empty; no logo uses CrooHQ', () => {
  const h = renderEmailHeader({ title: 'Reset Your Password' });
  assert(h.includes(CROO_EMAIL_LOGO));
  assert(h.includes('width="27%" align="right"'));
  assert(!h.includes('<p '));
});

Deno.test('unified header: escapes title and location, rejects non-https logo, ignores old line2 date', () => {
  const h = renderEmailHeader({ title: '<b>Hi</b>', location: '<i>Store</i>', logoUrl: 'javascript:alert(1)', line2: 'Thursday, December 24' });
  assert(h.includes('&lt;b&gt;Hi&lt;/b&gt;'));
  assert(h.includes('&lt;i&gt;Store&lt;/i&gt;'));
  assert(h.includes(CROO_EMAIL_LOGO));
  assert(!h.includes('December 24'));
});

Deno.test('date line sits above first data with divider; empty date renders nothing', () => {
  const d = renderEmailDateLine('Thursday, December 24, 2026');
  assert(d.includes('border-bottom:1px solid #e8e5df'));
  assert(d.includes('Thursday, December 24, 2026'));
  assertEquals(renderEmailDateLine(''), '');
  assertEquals(renderEmailDateLine(null), '');
});

Deno.test('footer keeps Powered by + CrooHQ logo and says Croo of Six LLC', () => {
  const f = renderEmailFooter();
  assert(f.includes('Powered by'));
  assert(f.includes('croo-logo-transparent.webp'));
  assert(f.includes('&copy; 2026 Croo of Six LLC. All rights reserved.'));
  assert(!f.includes('&copy; 2026 Croo.'));
});

Deno.test('document wrapper is responsive for phone widths', () => {
  const doc = wrapEmail(renderEmailHeader({ title: 'Daily Pulse' }));
  assert(doc.startsWith('<!DOCTYPE html>'));
  assert(doc.includes('max-width:600px'));
  assert(doc.includes('max-width:360px'));
  assert(doc.includes('name="viewport"'));
});

Deno.test('announcement body text is escaped with line breaks kept', () => {
  assertEquals(escapeEmailTextWithBreaks('<script>x</script>\nNext & last'), '&lt;script&gt;x&lt;/script&gt;<br>Next &amp; last');
});

Deno.test('title wraps only between words, never mid-word', () => {
  const h = renderEmailHeader({ title: 'Announcements', location: 'Georgetown' });
  const title = h.slice(h.indexOf('<h1'), h.indexOf('</h1>'));
  assert(!title.includes('overflow-wrap:anywhere'));
  assert(title.includes('overflow-wrap:break-word'));
});

Deno.test('fallback CrooHQ wordmark is wide; brand logo stays square', () => {
  const fallback = renderEmailHeader({ title: 'Announcements', location: 'Georgetown' });
  assert(fallback.includes('croo-fallback-logo'));
  assert(fallback.includes('width="96"'));
  assert(!fallback.includes('width="48" height="48"'));
  const brand = renderEmailHeader({ title: 'Daily Pulse', logoUrl: 'https://example.com/brand.png', alt: 'Playa Bowls', location: 'Georgetown' });
  assert(!brand.includes('croo-fallback-logo'));
  assert(brand.includes('width="48" height="48"'));
});
