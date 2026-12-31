// @vitest-environment node
// Badge wiring: the five listened-to tables join supabase_realtime once (re-runnable),
// nothing else changes, and undo removes only those five.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229060000_realtime_badge_wiring.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/realtime_badge_wiring.down.sql', 'utf8');
const FIVE = ['announcement_reads', 'chat_members', 'feed_badges', 'message_reactions', 'shift_offers'];

beforeAll(async () => {
  await db.exec(`
    ${[...FIVE, 'messages', 'checklist_responses', 'message_read_receipts'].map(t => `CREATE TABLE public.${t}(id int PRIMARY KEY);`).join('\n')}
    CREATE PUBLICATION supabase_realtime FOR TABLE public.messages, public.checklist_responses, public.message_read_receipts;`);
}, 30000);
afterAll(() => db.close());

const members = async () =>
  (await db.query<{ tablename: string }>(`SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY 1`)).rows.map(r => r.tablename);

it('adds the five tables and keeps the existing ones', async () => {
  await db.exec(migration);
  expect(await members()).toEqual([...FIVE, 'checklist_responses', 'message_read_receipts', 'messages'].sort());
});

it('is safe to run twice', async () => {
  await db.exec(migration);
  expect(await members()).toHaveLength(8);
});

it('undo removes only the five', async () => {
  await db.exec(undo);
  expect(await members()).toEqual(['checklist_responses', 'message_read_receipts', 'messages']);
  await db.exec(undo);
  expect(await members()).toHaveLength(3);
});
