// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, afterAll, it, expect } from 'vitest';
let db: PGlite;
const A = '00000000-0000-0000-0000-000000000001', B = '00000000-0000-0000-0000-000000000002';
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role; CREATE SCHEMA auth; ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid', true)::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated;`);
  await db.exec(readFileSync('drizzle/migrations/0120_theo_saved_comparisons.sql', 'utf8'));
  await db.exec(readFileSync('drizzle/migrations/0121_theo_saved_comparisons_hardening.sql', 'utf8'));
}, 20000);
beforeEach(async () => { await db.exec(`RESET ROLE; DELETE FROM theo_saved_comparisons; SET test.uid='${A}'; SET ROLE authenticated;`); });
afterAll(async () => { await db.close(); });
const insert = () => db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES ('Dashboard','Compare this week vs last week') RETURNING user_id`);
it('defaults ownership to the signed-in user', async () => { expect((await insert()).rows[0]).toEqual({ user_id: A }); });
it('refuses insertion for another owner', async () => {
  await expect(db.query(`INSERT INTO theo_saved_comparisons(user_id,title,prompt) VALUES('${B}','Other','Question')`)).rejects.toMatchObject({ code: '42501' });
});
it('keeps other users from reading, renaming, pinning or deleting', async () => {
  await insert(); await db.exec(`SET test.uid='${B}'`);
  expect((await db.query('SELECT * FROM theo_saved_comparisons')).rows).toEqual([]);
  expect((await db.query("UPDATE theo_saved_comparisons SET title='Other',pinned=true RETURNING id")).rows).toEqual([]);
  expect((await db.query('DELETE FROM theo_saved_comparisons RETURNING id')).rows).toEqual([]);
  await db.exec(`SET test.uid='${A}'`);
  expect((await db.query('SELECT count(*)::int AS count FROM theo_saved_comparisons')).rows[0]).toEqual({ count: 1 });
});
it('allows exactly 20 dashboards and rejects the 21st', async () => {
  for (let i = 0; i < 20; i++) await insert();
  await expect(insert()).rejects.toMatchObject({ code: '23514' });
  expect((await db.query('SELECT count(*)::int AS count FROM theo_saved_comparisons')).rows[0]).toEqual({ count: 20 });
});
it('allows owner rename, pin and delete', async () => {
  await insert();
  expect((await db.query("UPDATE theo_saved_comparisons SET title='Renamed',pinned=true RETURNING title,pinned")).rows[0]).toEqual({ title: 'Renamed', pinned: true });
  expect((await db.query('DELETE FROM theo_saved_comparisons RETURNING id')).rows).toHaveLength(1);
});
it('limits titles to 80 and prompts to 500 characters', async () => {
  await expect(db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES(repeat('a',81),'Question')`)).rejects.toMatchObject({ code: '23514' });
  await expect(db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES('Title',repeat('a',501))`)).rejects.toMatchObject({ code: '23514' });
  await expect(db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES('Title' || repeat(' ',80),'Question')`)).rejects.toMatchObject({ code: '23514' });
  await expect(db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES('Title','Question' || repeat(' ',500))`)).rejects.toMatchObject({ code: '23514' });
  await db.query(`INSERT INTO theo_saved_comparisons(title,prompt) VALUES(repeat('a',80),repeat('a',500))`);
});
it('grants no anonymous reads or writes', async () => {
  await db.exec('SET ROLE anon');
  await expect(db.query('SELECT * FROM theo_saved_comparisons')).rejects.toMatchObject({ code: '42501' });
  await expect(insert()).rejects.toMatchObject({ code: '42501' });
});