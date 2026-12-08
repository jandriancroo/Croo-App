import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Isolated in-memory Postgres only: no application credentials or live writes.
const db = new PGlite();
const superId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const draftId = '33333333-3333-4333-8333-333333333333';
const pubId = '44444444-4444-4444-8444-444444444444';
const tagId = '55555555-5555-4555-8555-555555555555';
async function asUser(id: string) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('test.user', $1, false)", [id]);
  await db.exec('SET ROLE authenticated');
}
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth, storage TO authenticated;
    CREATE FUNCTION public.is_super_admin(id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT id = '${superId}'::uuid $$;
    CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(),bucket_id text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT ALL ON storage.objects TO authenticated;`);
  await db.exec(readFileSync('drizzle/migrations/0127_knowledge_base.sql','utf8'));
  await db.exec(`INSERT INTO public.kb_articles(id,title,slug,body,status) VALUES
    ('${draftId}','Secret draft','draft','secret','draft'),
    ('${pubId}','Counting safe cash','counting','Use the closing process for cash counting at night','published');
    INSERT INTO public.kb_tags(id,name) VALUES ('${tagId}','nightly');
    INSERT INTO public.kb_article_tags(article_id,tag_id) VALUES ('${pubId}','${tagId}');`);
}, 30000);
afterAll(() => db.close());
describe('Knowledge Base isolated SQL security and search', () => {
  it('seeds exactly the eleven categories, no seeded articles', async () => {
    await db.exec('RESET ROLE');
    const r = await db.query<{ name: string }>('SELECT name FROM public.kb_categories ORDER BY sort_order');
    expect(r.rows.map(x => x.name)).toEqual(['Dashboard','Tasks & Checklists','Logs','Schedule','Chat','Time Tracking & Timecard','Inventory','Hiring','Reporting','Users & Settings','Theo']);
  });
  it('hides drafts from ordinary authenticated readers and search', async () => {
    await asUser(memberId);
    expect((await db.query('SELECT id FROM public.kb_articles')).rows).toHaveLength(1);
    expect((await db.query("SELECT * FROM public.search_kb('secret')")).rows).toEqual([]);
  });
  it('allows the super admin to read drafts', async () => { await asUser(superId); expect((await db.query('SELECT id FROM public.kb_articles')).rows).toHaveLength(2); });
  it('denies non-super-admin writes on every table', async () => {
    await asUser(memberId);
    for (const sql of ["INSERT INTO kb_categories(name,sort_order) VALUES('blocked',99)", "INSERT INTO kb_articles(title,slug) VALUES('blocked','blocked')", "INSERT INTO kb_tags(name) VALUES('blocked')", `INSERT INTO kb_article_tags VALUES('${draftId}','${tagId}')`, `INSERT INTO kb_article_categories SELECT '${pubId}',id FROM kb_categories LIMIT 1`]) {
      await expect(db.exec(sql)).rejects.toThrow(/row-level security/);
    }
    expect((await db.query(`UPDATE kb_articles SET title='blocked' WHERE id='${pubId}' RETURNING id`)).rows).toEqual([]);
    expect((await db.query(`DELETE FROM kb_articles WHERE id='${pubId}' RETURNING id`)).rows).toEqual([]);
  });
  it('denies anonymous tables and search', async () => {
    await db.exec('RESET ROLE; SET ROLE anon');
    await expect(db.exec('SELECT * FROM kb_articles')).rejects.toThrow(/permission denied/);
    await expect(db.exec("SELECT * FROM search_kb('count')")).rejects.toThrow(/permission denied/);
  });
  it('uses prefix plus English stemming and title priority', async () => {
    await asUser(memberId);
    const r = await db.query<{ match_type: string; title_hl: string }>("SELECT * FROM search_kb('count')");
    expect(r.rows[0].match_type).toBe('title');
    expect(r.rows[0].title_hl).toContain('<mark>Counting</mark>');
    expect((await db.query("SELECT * FROM search_kb('coun')")).rows).toHaveLength(1);
    expect((await db.query("SELECT * FROM search_kb('night')")).rows).toHaveLength(1);
    expect((await db.query("SELECT * FROM search_kb('   ')")).rows).toHaveLength(0);
    expect((await db.query("SELECT * FROM search_kb($1)", ["'; DROP TABLE kb_articles; --"])).rows).toHaveLength(0);
  });
  it('syncs tag text on link, rename, and deletion', async () => {
    await asUser(superId);
    expect((await db.query<{ tags_text: string }>(`SELECT tags_text FROM kb_articles WHERE id='${pubId}'`)).rows[0].tags_text).toBe('nightly');
    await db.exec(`UPDATE kb_tags SET name='opening' WHERE id='${tagId}'`);
    expect((await db.query<{ tags_text: string }>(`SELECT tags_text FROM kb_articles WHERE id='${pubId}'`)).rows[0].tags_text).toBe('opening');
    await db.exec(`DELETE FROM kb_article_tags WHERE article_id='${pubId}' AND tag_id='${tagId}'`);
    expect((await db.query<{ tags_text: string }>(`SELECT tags_text FROM kb_articles WHERE id='${pubId}'`)).rows[0].tags_text).toBe('');
  });
  it('restricts image writes to the super admin and correct bucket', async () => {
    await asUser(memberId);
    await expect(db.exec("INSERT INTO storage.objects(bucket_id) VALUES ('kb-images')")).rejects.toThrow(/row-level security/);
    await asUser(superId);
    await db.exec("INSERT INTO storage.objects(bucket_id) VALUES ('kb-images')");
    await expect(db.exec("INSERT INTO storage.objects(bucket_id) VALUES ('other')")).rejects.toThrow(/row-level security/);
  });
});
