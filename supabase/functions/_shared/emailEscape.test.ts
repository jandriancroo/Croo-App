import { assert, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { escapeEmailHtml } from './emailHeader.ts';

const files: [string, string[]][] = [
  ['../support-email-service/index.ts', [
    '${escapeEmailHtml(ticket.description)}',
    '${escapeEmailHtml(userName)}',
    '${escapeEmailHtml(message_content || "(no content)")}',
    '${escapeEmailHtml(c.title)}',
    '${escapeEmailHtml(item.name)}',
  ]],
  ['../auth-email-hook/index.ts', ['${escapeEmailHtml(email)}', 'href="${escapeEmailHtml(actionUrl)}"']],
  ['../user-service/index.ts', ['Hey ${escapeEmailHtml(fullName)}!', 'href="${escapeEmailHtml(resetLink)}"']],
  ['../hiring-email-service/index.ts', [
    'Hey ${escapeEmailHtml(fullName)}!',
    'escapeEmailHtml(fillHiringTokens(template.body, tokens))',
    '${escapeEmailHtml(applicantName)}',
    '${escapeEmailHtml(employeeName)}',
  ]],
  ['../send-weekly-schedule-email/index.ts', ['Hey ${escapeEmailHtml(firstName)}!']],
  ['../send-report-email/index.ts', ['href="${escapeHtml(downloadUrl)}"']],
  ['../notify-hiring-message/index.ts', ['href="${escapeHtml(chatUrl)}"']],
  ['./notifyEmail.ts', ['${e(content.paragraph)}', 'escapeEmailTextWithBreaks(content.announcement.body.trim())']],
];

Deno.test('escapeEmailHtml neutralizes tags and quotes', () => {
  assert(escapeEmailHtml('<img src=x onerror=alert(1)>') === '&lt;img src=x onerror=alert(1)&gt;');
  assert(escapeEmailHtml('" onclick="alert(1)') === '&quot; onclick=&quot;alert(1)');
  assert(escapeEmailHtml('A & B') === 'A &amp; B');
});

for (const [file, needles] of files) {
  Deno.test(`user text is escaped in ${file}`, async () => {
    const src = await Deno.readTextFile(new URL(file, import.meta.url));
    for (const needle of needles) assertStringIncludes(src, needle);
  });
}
