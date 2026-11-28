// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const staff = '00000000-0000-0000-0000-0000000000b1';
const outsider = '00000000-0000-0000-0000-0000000000b2';
const google = '20000000-0000-0000-0000-000000000001';
const ovation = '20000000-0000-0000-0000-000000000002';

async function setup() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA cron;
    CREATE TABLE cron.job(jobid serial PRIMARY KEY, jobname text, schedule text, command text);
    CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname, schedule, command) VALUES ($1,$2,$3) RETURNING jobid $$;
    CREATE FUNCTION cron.unschedule(bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = $1 RETURNING true $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE ovation_location_mappings(location_id uuid, ovation_location_id text);
    CREATE FUNCTION has_location_access(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = '${staff}'::uuid $$;
    CREATE TABLE location_settings(location_id uuid, timezone text, hours_open time, hours_close time);
    CREATE TABLE location_hours(location_id uuid, day_of_week int, open_time time, close_time time, is_closed boolean DEFAULT false);
    INSERT INTO locations VALUES ('${google}'),('${ovation}');
    INSERT INTO ovation_location_mappings VALUES ('${ovation}','ov-1');`);
  await db.exec(readFileSync('supabase/migrations/20261112200100_location_google_reviews.sql', 'utf8'));
  await db.exec(`INSERT INTO location_google_reviews(location_id, place_id, rating, user_rating_count) VALUES
    ('${google}','ChIJgoogle000001',4.5,10),('${ovation}','ChIJovation00001',4.1,5)`);
  await db.exec(readFileSync('drizzle/migrations/0112_google_reviews_per_store_window.sql', 'utf8'));
  await db.exec(`UPDATE location_google_reviews SET reviews = (SELECT jsonb_agg(jsonb_build_object('id', 'places/g/reviews/' || n, 'publishTime', '2026-11-0' || n || 'T00:00:00Z', 'text', 'r' || n)) FROM generate_series(1, 6) n) || '[{"id":"review-0","text":"fake"}]'::jsonb WHERE location_id = '${google}'`);
  await db.exec(readFileSync('drizzle/migrations/0113_google_review_items_history.sql', 'utf8'));
  return db;
}
async function asUser(db: PGlite, role: 'authenticated' | 'anon', uid: string | null) {
  await db.exec(`SET test.uid = '${uid ?? ''}'; SET ROLE ${role};`);
}

describe('location_google_reviews access', () => {
  it('store staff read their row; outsiders and anon read nothing', async () => {
    const db = await setup();
    try {
      await asUser(db, 'authenticated', staff);
      expect((await db.query(`SELECT location_id FROM location_google_reviews`)).rows.length).toBe(2);
      await asUser(db, 'authenticated', outsider);
      expect((await db.query(`SELECT location_id FROM location_google_reviews`)).rows.length).toBe(0);
      await db.exec('RESET ROLE');
      await asUser(db, 'anon', null);
      await expect(db.query(`SELECT 1 FROM location_google_reviews`)).rejects.toMatchObject({ code: '42501' });
      await expect(db.query(`SELECT * FROM get_location_google_reviews('${google}')`)).rejects.toMatchObject({ code: '42501' });
    } finally { await db.close(); }
  }, 20000);

  it('signed-in users cannot write', async () => {
    const db = await setup();
    try {
      await asUser(db, 'authenticated', staff);
      await expect(db.query(`UPDATE location_google_reviews SET rating = 5`)).rejects.toMatchObject({ code: '42501' });
      await expect(db.query(`INSERT INTO location_google_reviews(location_id, place_id) VALUES ('${google}','x')`)).rejects.toMatchObject({ code: '42501' });
      await expect(db.query(`DELETE FROM location_google_reviews`)).rejects.toMatchObject({ code: '42501' });
    } finally { await db.close(); }
  }, 20000);

  it('the app RPC hides Ovation stores and stores the caller cannot see', async () => {
    const db = await setup();
    try {
      await asUser(db, 'authenticated', staff);
      expect((await db.query(`SELECT * FROM get_location_google_reviews('${google}')`)).rows.length).toBe(1);
      expect((await db.query(`SELECT * FROM get_location_google_reviews('${ovation}')`)).rows.length).toBe(0);
      await asUser(db, 'authenticated', outsider);
      expect((await db.query(`SELECT * FROM get_location_google_reviews('${google}')`)).rows.length).toBe(0);
    } finally { await db.close(); }
  }, 20000);

  it('wakes hourly; the cron guard keeps its shape', async () => {
    const db = await setup();
    try {
      const jobs = (await db.query<{ schedule: string; command: string }>(`SELECT schedule, command FROM cron.job WHERE jobname = 'google-reviews-refresh'`)).rows;
      expect(jobs).toHaveLength(1);
      expect(jobs[0].schedule).toBe('17 * * * *');
      expect(jobs[0].command).toContain('WHERE public._google_reviews_refresh_due()');
    } finally { await db.close(); }
  }, 20000);

  it("each store's own local hours decide the window", async () => {
    const db = await setup();
    const win = async (id: string, ts: string) => ((await db.query<{ d: boolean }>(`SELECT public._location_in_review_window('${id}', '${ts}'::timestamptz) AS d`)).rows[0].d);
    const due = async (ts: string) => ((await db.query<{ d: boolean }>(`SELECT public._google_reviews_refresh_due('${ts}'::timestamptz) AS d`)).rows[0].d);
    try {
      // No settings row and no hours: ET 8-22 fallback (Wed 2026-12-02).
      expect(await win(google, '2026-12-02T13:17:00Z')).toBe(true);  // 8:17 EST
      expect(await win(google, '2026-12-02T12:17:00Z')).toBe(false); // 7:17 EST
      // Null timezone still falls back to ET.
      await db.exec(`INSERT INTO location_settings VALUES ('${google}', NULL, NULL, NULL)`);
      expect(await win(google, '2026-12-03T03:17:00Z')).toBe(true);  // 10:17 PM EST
      expect(await win(google, '2026-12-03T04:17:00Z')).toBe(false); // 11:17 PM EST
      // Chicago, no hours rows: 8-22 local.
      await db.exec(`UPDATE location_settings SET timezone = 'America/Chicago'`);
      expect(await win(google, '2026-12-03T04:17:00Z')).toBe(true);  // 10:17 PM CST
      expect(await win(google, '2026-12-02T13:17:00Z')).toBe(false); // 7:17 CST
      // Chicago with hours: Wed 10-20 (close hour inclusive), Sun 11-18, Mon closed.
      await db.exec(`INSERT INTO location_hours VALUES ('${google}',3,'10:00','20:00',false),('${google}',0,'11:00','18:00',false),('${google}',1,'10:00','20:00',true)`);
      expect(await win(google, '2026-12-02T16:17:00Z')).toBe(true);  // Wed 10:17 CST
      expect(await win(google, '2026-12-02T15:17:00Z')).toBe(false); // Wed 9:17
      expect(await win(google, '2026-12-03T02:17:00Z')).toBe(true);  // Wed 20:17
      expect(await win(google, '2026-12-03T03:17:00Z')).toBe(false); // Wed 21:17
      expect(await win(google, '2026-12-06T17:17:00Z')).toBe(true);  // Sun 11:17
      expect(await win(google, '2026-12-07T01:17:00Z')).toBe(false); // Sun 19:17
      expect(await win(google, '2026-12-07T18:17:00Z')).toBe(false); // Mon 12:17, closed
      // Wrap past midnight: Wed 18:00-02:00.
      await db.exec(`UPDATE location_hours SET open_time = '18:00', close_time = '02:00' WHERE day_of_week = 3`);
      expect(await win(google, '2026-12-03T05:17:00Z')).toBe(true);  // Wed 23:17
      expect(await win(google, '2026-12-02T08:17:00Z')).toBe(true);  // Wed 2:17
      expect(await win(google, '2026-12-02T18:17:00Z')).toBe(false); // Wed 12:17
      // Due if ANY active store is in its own window (ovation store: ET fallback).
      expect(await due('2026-12-02T18:17:00Z')).toBe(true);  // google out, ovation 1:17 PM EST in
      await db.exec(`UPDATE location_google_reviews SET active = false WHERE location_id = '${ovation}'`);
      expect(await due('2026-12-02T18:17:00Z')).toBe(false);
      expect(await due('2026-12-03T05:17:00Z')).toBe(true);
      await db.exec(`UPDATE location_google_reviews SET active = false`);
      expect(await due('2026-12-03T05:17:00Z')).toBe(false);
    } finally { await db.close(); }
  }, 20000);

  it('backfills real Google IDs, dedupes, and the app gets the 5 newest', async () => {
    const db = await setup();
    try {
      const n = async () => Number((await db.query<{ c: number }>(`SELECT count(*)::int AS c FROM location_google_review_items`)).rows[0].c);
      expect(await n()).toBe(6);
      await db.exec(readFileSync('drizzle/migrations/0113_google_review_items_history.sql', 'utf8').split('-- Backfill')[1].split('COMMENT ON COLUMN')[0].replace(/^[^\n]*\n/, ''));
      expect(await n()).toBe(6);
      await asUser(db, 'authenticated', staff);
      const r = (await db.query<{ reviews: { text: string }[] }>(`SELECT reviews FROM get_location_google_reviews('${google}')`)).rows[0].reviews;
      expect(r.map(x => x.text)).toEqual(['r6', 'r5', 'r4', 'r3', 'r2']);
      await asUser(db, 'authenticated', outsider);
      expect((await db.query(`SELECT 1 FROM location_google_review_items`)).rows.length).toBe(0);
      await expect(db.query(`INSERT INTO location_google_review_items(location_id, google_review_id, review) VALUES ('${google}','places/x','{}')`)).rejects.toMatchObject({ code: '42501' });
    } finally { await db.close(); }
  }, 20000);

  it('stores the last full pull time', async () => {
    const db = await setup();
    try {
      const cols = (await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'location_google_reviews'`)).rows.map(r => r.column_name);
      expect(cols).toEqual(expect.arrayContaining(['user_rating_count', 'last_full_fetch_at', 'fetched_at', 'reviews']));
    } finally { await db.close(); }
  }, 20000);
});
