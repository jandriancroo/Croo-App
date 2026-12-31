import { assert, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

Deno.test('diagnostics email uses the shared template and escapes the recipient', async () => {
  const src = await Deno.readTextFile(new URL('../utility-service/index.ts', import.meta.url));
  assertStringIncludes(src, 'renderEmailHeader({ title: "Croo Diagnostics" })');
  assertStringIncludes(src, 'escapeEmailHtml(to)');
  assertStringIncludes(src, 'renderEmailFooter()');
  assert(!src.includes('html: `<p>Diagnostics email'));
});

Deno.test('customer review notice migration uses the unified template and keeps Jordan as the only recipient', async () => {
  const sql = await Deno.readTextFile(new URL('../../migrations/20261226210000_customer_review_notice_unified_template.sql', import.meta.url));
  assertStringIncludes(sql, 'create or replace function public.customer_reviews_notify_pending()');
  assertStringIncludes(sql, "array['jordan@croohq.com']");
  assertStringIncludes(sql, 'New customer review waiting for approval');
  assertStringIncludes(sql, 'Customer Review');
  assertStringIncludes(sql, 'croo-fallback-logo');
  assertStringIncludes(sql, '&copy; 2026 Croo of Six LLC. All rights reserved.');
  assertStringIncludes(sql, 'public.customer_review_html_escape(new.final_text)');
  assertStringIncludes(sql, "'customer_review_pending_'");
  assert(!sql.includes('font-family:Arial,Helvetica,sans-serif'));
  const down = await Deno.readTextFile(new URL('../../../SHARED_WORKSPACE/undo/customer_review_notice_unified_template.down.sql', import.meta.url));
  assertStringIncludes(down, 'font-family:Arial,Helvetica,sans-serif');
  assertStringIncludes(down, "array['jordan@croohq.com']");
});
