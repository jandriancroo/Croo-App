// @vitest-environment node
// Migration 0146_punch_clock_theme_realtime on PGlite: adds exactly the two theme tables to
// supabase_realtime, is idempotent, skips cleanly without the publication, undo removes only them.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('drizzle/migrations/0146_punch_clock_theme_realtime.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/0146_punch_clock_theme_realtime.down.sql', 'utf8');

async function setup(withPublication: boolean) {
  const db = new PGlite();
  await db.exec(`CREATE TABLE location_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid);
    CREATE TABLE punch_clock_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid);
    CREATE TABLE messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE time_punches(id uuid PRIMARY KEY DEFAULT gen_random_uuid());`);
  if (withPublication) await db.exec('CREATE PUBLICATION supabase_realtime FOR TABLE messages');
  return db;
}
const pubTables = async (db: PGlite) =>
  (await db.query<{ tablename: string }>("SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY 1")).rows.map((r) => r.tablename);

describe('0146 punch clock theme realtime', () => {
  it('adds only location_settings + punch_clock_templates, twice safely, and undo removes only them', async () => {
    const db = await setup(true);
    await db.exec(sql);
    await db.exec(sql);
    expect(await pubTables(db)).toEqual(['location_settings', 'messages', 'punch_clock_templates']);
    await db.exec(undo);
    await db.exec(undo);
    expect(await pubTables(db)).toEqual(['messages']);
  });

  it('skips cleanly where the publication does not exist', async () => {
    const db = await setup(false);
    await db.exec(sql);
    await db.exec(undo);
    expect(await pubTables(db)).toEqual([]);
  });
});
