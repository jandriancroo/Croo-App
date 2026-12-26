import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Isolated in-memory Postgres only: no application credentials or live writes.
const db = new PGlite();
const superId = '11111111-1111-4111-8111-111111111111';
const johnny = '6db8bfef-a843-406c-a9e8-21f965ea2168';
const jim = '6d203023-0898-451b-a04c-bb875188a2b4';
const otherAdmin = '77777777-7777-4777-8777-777777777777';
const memberId = '22222222-2222-4222-8222-222222222222';
const draftId = '33333333-3333-4333-8333-333333333333';
const pubId = '44444444-4444-4444-8444-444444444444';
const tagId = '55555555-5555-4555-8555-555555555555';

async function asUser(id: string) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('test.user', $1, false)", [id]);
  await db.exec('SET ROLE authenticated');
}
async function policies() {
  await db.exec('RESET ROLE');
  const r = await db.query<{ k: string; cmd: string; qual: string | null; with_check: string | null }>(
    "SELECT schemaname||'.'||tablename||'.'||policyname AS k, cmd, qual, with_check FROM pg_policies WHERE tablename LIKE 'kb\\_%' OR policyname LIKE 'kb%' ORDER BY 1");
  return r.rows;
}
let before: Awaited<ReturnType<typeof policies>> = [];

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth, storage TO authenticated;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY);
    CREATE TABLE public.user_roles(user_id uuid, role text);
    INSERT INTO public.profiles VALUES ('${superId}'),('${johnny}'),('${jim}'),('${otherAdmin}'),('${memberId}');
    INSERT INTO public.user_roles VALUES ('${superId}','super_admin'),('${johnny}','org_admin'),('${jim}','admin'),('${otherAdmin}','admin'),('${memberId}','employee');
    CREATE FUNCTION public.is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
    CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT ALL ON storage.objects TO authenticated;`);
  await db.exec(readFileSync('drizzle/migrations/0127_knowledge_base.sql', 'utf8'));
  await db.exec(`INSERT INTO public.kb_articles(id,title,slug,body,status) VALUES
    ('${draftId}','Secret draft','draft','secret','draft'),
    ('${pubId}','Counting safe cash','counting','cash','published');
    INSERT INTO public.kb_tags(id,name) VALUES ('${tagId}','nightly');
    INSERT INTO public.kb_article_tags(article_id,tag_id) VALUES ('${pubId}','${tagId}');
    INSERT INTO storage.objects(bucket_id,name) VALUES ('kb-images','a/one.png'), ('other-bucket','x.png');`);
  before = await policies();
  await db.exec(readFileSync('supabase/migrations/0171_kb_editors.sql', 'utf8'));
}, 30000);
afterAll(() => db.close());

describe('0171 Knowledge Base editors', () => {
  it('allowlists exactly Johnny Tellez and Jim Doody, both enabled', async () => {
    await db.exec('RESET ROLE');
    const r = await db.query<{ user_id: string; enabled: boolean }>('SELECT user_id, enabled FROM public.kb_editors ORDER BY user_id');
    expect(r.rows.map(x => x.user_id).sort()).toEqual([johnny, jim].sort());
    expect(r.rows.every(x => x.enabled)).toBe(true);
  });

  it('leaves every DELETE policy on articles, categories, tags and images super admin only', async () => {
    const after = await policies();
    const dels = after.filter(p => p.cmd === 'DELETE' && !p.k.endsWith('kb_editor_unlink'));
    const delsBefore = before.filter(p => p.cmd === 'DELETE');
    expect(dels).toEqual(delsBefore);
    expect(dels.map(p => p.k)).toEqual(expect.arrayContaining([
      'public.kb_articles.kb_delete', 'public.kb_categories.kb_delete', 'public.kb_tags.kb_delete', 'storage.objects.kb_images_delete',
    ]));
    for (const p of dels) expect(p.qual).toContain('is_super_admin');
    // Category management unchanged.
    expect(after.filter(p => p.k.startsWith('public.kb_categories.'))).toEqual(before.filter(p => p.k.startsWith('public.kb_categories.')));
    expect(after.find(p => p.k === 'storage.objects.kb_images_update')).toEqual(before.find(p => p.k === 'storage.objects.kb_images_update'));
  });

  it('lets Johnny and Jim read drafts, create, edit, publish, tag and upload screenshots', async () => {
    for (const id of [johnny, jim]) {
      await asUser(id);
      expect((await db.query<{ ok: boolean }>('SELECT public.is_kb_editor() AS ok')).rows[0].ok).toBe(true);
      expect((await db.query(`SELECT id FROM public.kb_articles WHERE id='${draftId}'`)).rows).toHaveLength(1);
      expect((await db.query("SELECT * FROM public.search_kb('secret')")).rows).toHaveLength(1);
      const newId = (await db.query<{ id: string }>(`INSERT INTO kb_articles(title,slug,created_by,status) VALUES('By editor','by-editor-${id.slice(0, 4)}','${id}','draft') RETURNING id`)).rows[0].id;
      expect((await db.query(`UPDATE kb_articles SET body='edited', status='published' WHERE id='${newId}' RETURNING id`)).rows).toHaveLength(1);
      expect((await db.query(`UPDATE kb_articles SET title='Draft edited' WHERE id='${draftId}' RETURNING id`)).rows).toHaveLength(1);
      const tag = (await db.query<{ id: string }>(`INSERT INTO kb_tags(name) VALUES('tag-${id.slice(0, 4)}') ON CONFLICT (name) DO UPDATE SET name = excluded.name RETURNING id`)).rows[0].id;
      await db.exec(`INSERT INTO kb_article_tags VALUES('${newId}','${tag}')`);
      await db.exec(`INSERT INTO kb_article_categories SELECT '${newId}', id FROM kb_categories LIMIT 1`);
      // Removing a tag from the article (link row only) works while editing.
      expect((await db.query(`DELETE FROM kb_article_tags WHERE article_id='${newId}' RETURNING tag_id`)).rows).toHaveLength(1);
      expect((await db.query(`DELETE FROM kb_article_categories WHERE article_id='${newId}' RETURNING category_id`)).rows).toHaveLength(1);
      await db.exec(`INSERT INTO storage.objects(bucket_id,name) VALUES ('kb-images','${newId}/shot.png')`);
    }
  });

  it('does not let editors delete articles, tags, categories or screenshots', async () => {
    for (const id of [johnny, jim]) {
      await asUser(id);
      expect((await db.query(`DELETE FROM kb_articles WHERE id='${pubId}' RETURNING id`)).rows).toEqual([]);
      expect((await db.query(`DELETE FROM kb_articles WHERE id='${draftId}' RETURNING id`)).rows).toEqual([]);
      expect((await db.query(`DELETE FROM kb_tags WHERE id='${tagId}' RETURNING id`)).rows).toEqual([]);
      expect((await db.query('DELETE FROM kb_categories RETURNING id')).rows).toEqual([]);
      expect((await db.query("DELETE FROM storage.objects WHERE bucket_id='kb-images' RETURNING id")).rows).toEqual([]);
      await expect(db.exec("INSERT INTO kb_categories(name,sort_order) VALUES('nope',99)")).rejects.toThrow(/row-level security/);
    }
  });

  it('gives other admins and employees nothing new', async () => {
    for (const id of [otherAdmin, memberId]) {
      await asUser(id);
      expect((await db.query<{ ok: boolean }>('SELECT public.is_kb_editor() AS ok')).rows[0].ok).toBe(false);
      expect((await db.query(`SELECT id FROM public.kb_articles WHERE id='${draftId}'`)).rows).toEqual([]);
      await expect(db.exec("INSERT INTO kb_articles(title,slug) VALUES('blocked','blocked')")).rejects.toThrow(/row-level security/);
      await expect(db.exec("INSERT INTO kb_tags(name) VALUES('blocked')")).rejects.toThrow(/row-level security/);
      await expect(db.exec("INSERT INTO storage.objects(bucket_id,name) VALUES ('kb-images','b.png')")).rejects.toThrow(/row-level security/);
      expect((await db.query(`UPDATE kb_articles SET title='blocked' WHERE id='${pubId}' RETURNING id`)).rows).toEqual([]);
      expect((await db.query(`DELETE FROM kb_article_tags WHERE article_id='${pubId}' RETURNING tag_id`)).rows).toEqual([]);
    }
  });

  it('keeps the allowlist private and turns an editor off with enabled = false', async () => {
    await asUser(johnny);
    await expect(db.exec('SELECT * FROM public.kb_editors')).rejects.toThrow(/permission denied/);
    await db.exec('RESET ROLE');
    await db.query('UPDATE public.kb_editors SET enabled = false WHERE user_id = $1', [jim]);
    await asUser(jim);
    expect((await db.query<{ ok: boolean }>('SELECT public.is_kb_editor() AS ok')).rows[0].ok).toBe(false);
    expect((await db.query('SELECT id FROM public.kb_articles WHERE status = \'draft\'')).rows).toEqual([]);
    await db.exec('RESET ROLE');
    await db.query('UPDATE public.kb_editors SET enabled = true WHERE user_id = $1', [jim]);
  });

  it('super admin keeps full access including delete', async () => {
    await asUser(superId);
    expect((await db.query<{ ok: boolean }>('SELECT public.is_kb_editor() AS ok')).rows[0].ok).toBe(true);
    expect((await db.query("SELECT id FROM kb_articles WHERE status='draft'")).rows.length).toBeGreaterThan(0);
    await db.exec("INSERT INTO kb_articles(id,title,slug) VALUES ('66666666-6666-4666-8666-666666666666','temp','temp')");
    expect((await db.query("DELETE FROM kb_articles WHERE slug='temp' RETURNING id")).rows).toHaveLength(1);
  });

  it('signed-out users cannot call the editor check', async () => {
    await db.exec('RESET ROLE; SET ROLE anon');
    await expect(db.exec('SELECT public.is_kb_editor()')).rejects.toThrow(/permission denied/);
  });

  it('undo file restores the original policies and removes the allowlist', async () => {
    await db.exec('RESET ROLE');
    await db.exec(readFileSync('SHARED_WORKSPACE/undo/0171_kb_editors.down.sql', 'utf8'));
    expect(await policies()).toEqual(before);
    expect((await db.query<{ t: string | null }>("SELECT to_regclass('public.kb_editors')::text AS t")).rows[0].t).toBeNull();
  });
});
