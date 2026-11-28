import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const author = '00000000-0000-0000-0000-000000000001';
const crew = '00000000-0000-0000-0000-000000000002';
const admin = '00000000-0000-0000-0000-000000000003';
const otherAdmin = '00000000-0000-0000-0000-000000000004';
const orgAdmin = '00000000-0000-0000-0000-000000000005';
const superAdmin = '00000000-0000-0000-0000-000000000006';
const location = '10000000-0000-0000-0000-000000000001';
const brand = '20000000-0000-0000-0000-000000000001';
const org = '30000000-0000-0000-0000-000000000001';
const post = '40000000-0000-0000-0000-000000000001';
const brandPost = '40000000-0000-0000-0000-000000000002';
const comment = '50000000-0000-0000-0000-000000000001';
const brandComment = '50000000-0000-0000-0000-000000000002';
let db: PGlite;

async function asUser(id: string) {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', false); SET ROLE authenticated;`);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT (current_setting('request.jwt.claims', true)::jsonb->>'sub')::uuid $$;
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    CREATE TABLE organization_members(user_id uuid, organization_id uuid, org_role text);
    CREATE TABLE organizations(id uuid PRIMARY KEY, brand_id uuid);
    CREATE TABLE announcement_posts(id uuid PRIMARY KEY, location_id uuid, brand_id uuid);
    CREATE TABLE announcement_comments(id uuid PRIMARY KEY, post_id uuid, author_id uuid, body text, media jsonb DEFAULT '[]'::jsonb, edited_at timestamptz, deleted_at timestamptz);
    CREATE FUNCTION has_role(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2) $$;
    CREATE FUNCTION has_role_or_higher(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=$1 AND role IN ('admin','org_admin','brand_admin','fbc','super_admin')) $$;
    CREATE FUNCTION is_org_admin(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM organization_members WHERE user_id=$1 AND organization_id=$2 AND org_role='admin') $$;
    CREATE FUNCTION has_location_access(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT has_role($1,'super_admin') OR EXISTS (SELECT 1 FROM user_locations WHERE user_id=$1 AND location_id=$2) $$;
    INSERT INTO user_roles VALUES ('${author}','team_member'),('${crew}','team_member'),('${admin}','admin'),('${otherAdmin}','admin'),('${orgAdmin}','org_admin'),('${superAdmin}','super_admin');
    INSERT INTO user_locations VALUES ('${admin}','${location}');
    INSERT INTO organizations VALUES ('${org}','${brand}');
    INSERT INTO organization_members VALUES ('${orgAdmin}','${org}','admin');
    INSERT INTO announcement_posts VALUES ('${post}','${location}','${brand}'),('${brandPost}',NULL,'${brand}');
  `);
  await db.exec(readFileSync('drizzle/migrations/0115_announcement_comment_edit_restore.sql', 'utf8'));
  await db.exec(readFileSync('drizzle/migrations/0116_announcement_comment_gif_media_guard.sql', 'utf8'));
}, 20000);

beforeEach(async () => {
  await db.exec(`RESET ROLE; DELETE FROM announcement_comments;
    INSERT INTO announcement_comments(id,post_id,author_id,body) VALUES ('${comment}','${post}','${author}','Original'),('${brandComment}','${brandPost}','${author}','Brand original');`);
});
afterAll(async () => { await db?.close(); });

describe('announcement comment permissions', () => {
  it('GIF guard accepts existing empty/null media and Giphy CDN GIFs', async () => {
    for (const media of [null, [], [{ url: 'https://i.giphy.com/a.gif', type: 'image/gif' }], [{ url: 'https://media123.giphy.com/a.gif', type: 'image/gif' }]]) {
      await db.query(`UPDATE announcement_comments SET media=$1::jsonb WHERE id=$2`, [JSON.stringify(media), comment]);
      expect((await db.query(`SELECT media FROM announcement_comments WHERE id=$1`, [comment])).rows[0]).toEqual({ media });
    }
  });
  it.each([
    'http://media.giphy.com/a.gif', 'https://evil.com/a.gif',
    'https://media.giphy.com.evil.com/a.gif', 'https://mediaevil.giphy.com/a.gif',
    'https://media.giphy.com@evil.com/a.gif', 'https://user@media.giphy.com/a.gif',
    'https://media.giphy.com:444/a.gif', 'https://media.giphy.com\\@evil.com/a.gif',
    ' https://media.giphy.com/a.gif', 'javascript:alert(1)',
  ])('GIF guard rejects untrusted URL on insert and update: %s', async url => {
    const media = JSON.stringify([{ url, type: 'image/gif' }]);
    await expect(db.query(`UPDATE announcement_comments SET media=$1::jsonb WHERE id=$2`, [media, comment])).rejects.toMatchObject({ code: '22023' });
    await expect(db.query(`INSERT INTO announcement_comments(id,post_id,author_id,body,media) VALUES ('50000000-0000-0000-0000-000000000003',$1,$2,'',$3::jsonb)`, [post, author, media])).rejects.toMatchObject({ code: '22023' });
  });
  it.each([{}, [null], [{ type: 'image/gif' }], [{ url: 123, type: 'image/gif' }], [{ url: 'https://i.giphy.com/a.gif', type: 'text/html' }]])('GIF guard rejects malformed media %j', async media => {
    await expect(db.query(`UPDATE announcement_comments SET media=$1::jsonb WHERE id=$2`, [JSON.stringify(media), comment])).rejects.toMatchObject({ code: '22023' });
  });
  it('crew cannot edit or delete another author’s comment', async () => {
    await asUser(crew);
    await expect(db.query(`SELECT edit_announcement_comment('${comment}','Changed')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT soft_delete_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
  });
  it('another-store admin cannot edit, delete, or restore', async () => {
    await asUser(otherAdmin);
    await expect(db.query(`SELECT edit_announcement_comment('${comment}','Changed')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT soft_delete_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
    await db.exec(`RESET ROLE; UPDATE announcement_comments SET deleted_at=now() WHERE id='${comment}'`);
    await asUser(otherAdmin);
    await expect(db.query(`SELECT restore_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
  });
  it('author can edit own body; whitespace is trimmed and edited_at is stamped', async () => {
    await asUser(author);
    await db.query(`SELECT edit_announcement_comment('${comment}','  Updated  ')`);
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT body, edited_at IS NOT NULL AS edited FROM announcement_comments WHERE id='${comment}'`)).rows[0]).toEqual({ body: 'Updated', edited: true });
  });
  it('author can delete but cannot restore even their own comment', async () => {
    await asUser(author);
    await db.query(`SELECT soft_delete_announcement_comment('${comment}')`);
    await expect(db.query(`SELECT restore_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT deleted_at IS NOT NULL AS deleted FROM announcement_comments WHERE id='${comment}'`)).rows[0]).toEqual({ deleted: true });
  });
  it('store-scoped admin can edit, delete, and restore', async () => {
    await asUser(admin);
    await db.exec(`SELECT edit_announcement_comment('${comment}','Admin edit'); SELECT soft_delete_announcement_comment('${comment}'); SELECT restore_announcement_comment('${comment}')`);
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT body, deleted_at FROM announcement_comments WHERE id='${comment}'`)).rows[0]).toEqual({ body: 'Admin edit', deleted_at: null });
  });
  it('brand-wide moderation requires admin membership in the owning organization', async () => {
    await asUser(admin);
    await expect(db.query(`SELECT edit_announcement_comment('${brandComment}','Wrong org')`)).rejects.toMatchObject({ code: '42501' });
    await asUser(orgAdmin);
    await db.query(`SELECT edit_announcement_comment('${brandComment}','Org edit')`);
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT body FROM announcement_comments WHERE id='${brandComment}'`)).rows[0]).toEqual({ body: 'Org edit' });
  });
  it('super admin can moderate brand-wide comments', async () => {
    await asUser(superAdmin);
    await db.exec(`SELECT soft_delete_announcement_comment('${brandComment}'); SELECT restore_announcement_comment('${brandComment}')`);
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT deleted_at FROM announcement_comments WHERE id='${brandComment}'`)).rows[0]).toEqual({ deleted_at: null });
  });
  it('rejects empty and over-4000-character text; accepts exactly 4000', async () => {
    await asUser(author);
    await expect(db.query(`SELECT edit_announcement_comment('${comment}','   ')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT edit_announcement_comment('${comment}',repeat('a',4001))`)).rejects.toMatchObject({ code: '42501' });
    await db.query(`SELECT edit_announcement_comment('${comment}',repeat('a',4000))`);
    await db.exec('RESET ROLE');
    expect((await db.query(`SELECT char_length(body) AS length FROM announcement_comments WHERE id='${comment}'`)).rows[0]).toEqual({ length: 4000 });
  });
  it('deleted comments cannot be edited or deleted again; live comments cannot be restored', async () => {
    await asUser(admin);
    await expect(db.query(`SELECT restore_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
    await db.query(`SELECT soft_delete_announcement_comment('${comment}')`);
    await expect(db.query(`SELECT edit_announcement_comment('${comment}','Changed')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT soft_delete_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
  });
  it('helper is private and anonymous callers cannot invoke comment actions', async () => {
    await asUser(admin);
    await expect(db.query(`SELECT _can_moderate_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
    await db.exec('RESET ROLE; SET ROLE anon');
    await expect(db.query(`SELECT edit_announcement_comment('${comment}','Changed')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT soft_delete_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query(`SELECT restore_announcement_comment('${comment}')`)).rejects.toMatchObject({ code: '42501' });
  });
});