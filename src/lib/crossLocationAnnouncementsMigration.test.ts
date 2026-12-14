import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// PGlite regression tests for 0149 cross-location announcements (Andy's 3 security rules + dedupe).
// Live policies / helpers copied from production (Dec 13 2026) so the new rules run against the real ones.

const u = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const L = (n: number) => '10000000-0000-0000-0000-' + String(n).padStart(12, '0');
const orgA = '30000000-0000-0000-0000-000000000001';
const orgB = '30000000-0000-0000-0000-000000000002';
const brand = '20000000-0000-0000-0000-000000000001';

// Stores: A1..A5 in org A (A5 switched off), B1 in org B.
const A1 = L(1), A2 = L(2), A3 = L(3), A4 = L(4), A5 = L(5), B1 = L(11);
const orgAdmin = u(1);      // organization_members admin of org A, user_roles org_admin, no user_locations
const district = u(2);      // admin role, scoped to A1..A3
const manager = u(3);       // manager, scoped to A1 + A2
const superAdmin = u(4);    // super_admin
const crewA2 = u(5);        // team member at A2
const crewA4 = u(6);        // team member at A4 (not targeted)
const crewB1 = u(7);        // team member in org B
const smA2 = u(8);          // shift manager at A2
const multi = u(9);         // team member at A1, A2, A3 (dedupe)
const chEveryoneA1 = '60000000-0000-0000-0000-000000000001';
const chManagersA1 = '60000000-0000-0000-0000-000000000002';

let db: PGlite;

async function asUser(id: string) {
  const claims = JSON.stringify({ sub: id, role: 'authenticated' });
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec('SET ROLE authenticated');
}
async function root() { await db.exec('RESET ROLE'); }
const arr = (ids: string[]) => '{' + ids.join(',') + '}';
async function createPost(home: string, stores: string[], channel: string | null = null) {
  const r = await db.query<{ id: string }>(
    'SELECT (create_announcement_post($1::uuid, $2::uuid[], $3::uuid, NULL, true, false, $4, $5)).id AS id',
    [home, arr(stores), channel, 'Subject', 'Body'],
  );
  return r.rows[0].id;
}
async function counts() {
  await root();
  const p = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM announcement_posts');
  const t = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM announcement_post_locations');
  return { posts: p.rows[0].n, targets: t.rows[0].n };
}
async function visibleTo(user: string, postId: string) {
  await asUser(user);
  const r = await db.query('SELECT id FROM announcement_posts WHERE id = $1', [postId]);
  await root();
  return r.rows.length === 1;
}
const commentPolicies = async () => (await db.query("SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE tablename = 'announcement_comments' ORDER BY 1")).rows;

const LIVE_SCHEMA = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
  GRANT USAGE ON SCHEMA auth TO authenticated, anon;
  GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
  CREATE TABLE user_roles(user_id uuid, role text);
  CREATE TABLE user_locations(user_id uuid, location_id uuid);
  CREATE TABLE organization_members(user_id uuid, organization_id uuid, org_role text);
  CREATE TABLE locations(id uuid PRIMARY KEY, organization_id uuid, brand_id uuid, is_active boolean DEFAULT true);
  CREATE TABLE brand_members(user_id uuid, brand_id uuid);
  CREATE TABLE announcement_channels(id uuid PRIMARY KEY, location_id uuid, brand_id uuid, audience_type text, is_active boolean DEFAULT true);
  CREATE TABLE announcement_posts(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), author_id uuid NOT NULL, location_id uuid, brand_id uuid, channel_id uuid,
    badge_id uuid, is_announcement boolean NOT NULL DEFAULT false, require_confirm boolean NOT NULL DEFAULT false,
    subject text, body text NOT NULL DEFAULT '', media jsonb NOT NULL DEFAULT '[]'::jsonb, pinned boolean NOT NULL DEFAULT false,
    allow_comments boolean NOT NULL DEFAULT true, deleted_at timestamptz, edited_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE announcement_reads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, post_id uuid, chat_id uuid, UNIQUE(post_id, user_id));
  CREATE TABLE announcement_comments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid, author_id uuid, body text, deleted_at timestamptz);
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

  CREATE FUNCTION is_super_admin(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'super_admin') $$;
  CREATE FUNCTION has_role_or_higher(_user_id uuid, _minimum_role text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role = ANY(CASE _minimum_role
      WHEN 'shift_manager' THEN ARRAY['shift_manager_in_training','shift_manager','manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin']
      WHEN 'manager' THEN ARRAY['manager','general_manager','admin','org_admin','fbc','brand_admin','super_admin']
      WHEN 'admin' THEN ARRAY['admin','org_admin','fbc','brand_admin','super_admin']
      ELSE ARRAY[]::text[] END)) $$;
  CREATE FUNCTION is_org_admin(_user_id uuid, _organization_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = _user_id AND organization_id = _organization_id AND org_role = 'admin') $$;
  CREATE FUNCTION has_location_access(_user_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT is_super_admin(_user_id)
      OR EXISTS (SELECT 1 FROM public.user_locations WHERE user_id = _user_id AND location_id = _location_id)
      OR EXISTS (SELECT 1 FROM public.locations l JOIN public.organization_members om ON om.organization_id = l.organization_id
                 WHERE l.id = _location_id AND om.user_id = _user_id AND om.org_role = 'admin') $$;
  CREATE FUNCTION user_qualifies_for_channel_audience(_user_id uuid, _channel_id uuid, _location_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE
      WHEN _user_id IS NULL THEN false
      WHEN public.has_role_or_higher(_user_id, 'admin') THEN true
      WHEN _channel_id IS NULL THEN EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.location_id = _location_id AND ul.user_id = _user_id)
      ELSE EXISTS (
        SELECT 1 FROM public.announcement_channels c LEFT JOIN public.locations l ON l.id = _location_id
        WHERE c.id = _channel_id
          AND (c.location_id = _location_id OR (c.location_id IS NULL AND c.brand_id IS NOT NULL AND c.brand_id = l.brand_id))
          AND EXISTS (SELECT 1 FROM public.user_locations ul WHERE ul.location_id = _location_id AND ul.user_id = _user_id)
          AND (c.audience_type = 'everyone' OR (c.audience_type = 'managers' AND public.has_role_or_higher(_user_id, 'shift_manager'))))
    END $$;
  CREATE FUNCTION feed_channel_audience_recipients(_location_id uuid, _channel_id uuid) RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT ul.user_id FROM public.user_locations ul
    WHERE ul.location_id = _location_id AND public.user_qualifies_for_channel_audience(ul.user_id, _channel_id, _location_id) $$;

  ALTER TABLE announcement_posts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE announcement_reads ENABLE ROW LEVEL SECURITY;
  ALTER TABLE announcement_comments ENABLE ROW LEVEL SECURITY;
  ALTER TABLE announcement_channels ENABLE ROW LEVEL SECURITY;
  CREATE POLICY "Channels readable" ON announcement_channels FOR SELECT TO authenticated USING (true);
  CREATE POLICY "Location members create feed posts" ON announcement_posts FOR INSERT TO authenticated WITH CHECK (
    (author_id = auth.uid()) AND (location_id IS NOT NULL)
    AND (has_role_or_higher(auth.uid(), 'admin') OR EXISTS (SELECT 1 FROM user_locations ul WHERE ul.location_id = announcement_posts.location_id AND ul.user_id = auth.uid()))
    AND ((channel_id IS NULL) OR user_qualifies_for_channel_audience(auth.uid(), channel_id, location_id))
    AND (has_role_or_higher(auth.uid(), 'manager') OR ((is_announcement = false) AND (pinned = false) AND ((channel_id IS NULL)
      OR EXISTS (SELECT 1 FROM announcement_channels c WHERE c.id = announcement_posts.channel_id AND c.audience_type = 'everyone')
      OR has_role_or_higher(auth.uid(), 'shift_manager')))));
  CREATE POLICY "Posts readable by audience members" ON announcement_posts FOR SELECT TO authenticated USING (
    (deleted_at IS NULL) AND (has_role_or_higher(auth.uid(), 'admin')
      OR ((location_id IS NOT NULL) AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.location_id = announcement_posts.location_id AND ul.user_id = auth.uid())
          AND user_qualifies_for_channel_audience(auth.uid(), channel_id, location_id))
      OR ((location_id IS NULL) AND (brand_id IS NOT NULL) AND EXISTS (SELECT 1 FROM brand_members bm WHERE bm.brand_id = announcement_posts.brand_id AND bm.user_id = auth.uid()))));
  CREATE POLICY "Author or admin delete posts" ON announcement_posts FOR DELETE TO authenticated USING ((author_id = auth.uid()) OR has_role_or_higher(auth.uid(), 'admin'));
  CREATE POLICY "Users can mark announcements as opened" ON announcement_reads FOR INSERT TO authenticated WITH CHECK (
    (auth.uid() = user_id) AND (post_id IS NOT NULL) AND EXISTS (SELECT 1 FROM announcement_posts ap WHERE ap.id = announcement_reads.post_id AND ap.deleted_at IS NULL
      AND (has_role_or_higher(auth.uid(), 'admin') OR ((ap.location_id IS NOT NULL)
        AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.location_id = ap.location_id AND ul.user_id = auth.uid())
        AND user_qualifies_for_channel_audience(auth.uid(), ap.channel_id, ap.location_id)))));
  CREATE POLICY "Users can view announcement reads" ON announcement_reads FOR SELECT TO authenticated USING (
    (post_id IS NOT NULL) AND EXISTS (SELECT 1 FROM announcement_posts ap WHERE ap.id = announcement_reads.post_id AND ap.deleted_at IS NULL
      AND (has_role_or_higher(auth.uid(), 'admin') OR ((ap.location_id IS NOT NULL)
        AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.location_id = ap.location_id AND ul.user_id = auth.uid())
        AND user_qualifies_for_channel_audience(auth.uid(), ap.channel_id, ap.location_id)))));
  CREATE POLICY "Comments readable when post readable" ON announcement_comments FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM announcement_posts p WHERE p.id = announcement_comments.post_id) AND ((deleted_at IS NULL) OR has_role_or_higher(auth.uid(), 'admin')));
  CREATE POLICY "Users create comments on visible posts" ON announcement_comments FOR INSERT TO authenticated WITH CHECK (
    (author_id = auth.uid()) AND EXISTS (SELECT 1 FROM announcement_posts p WHERE p.id = announcement_comments.post_id));
`;

const SEED = `
  INSERT INTO locations(id, organization_id, brand_id) VALUES
    ('${A1}','${orgA}','${brand}'),('${A2}','${orgA}','${brand}'),('${A3}','${orgA}','${brand}'),('${A4}','${orgA}','${brand}'),('${A5}','${orgA}','${brand}'),('${B1}','${orgB}','${brand}');
  UPDATE locations SET is_active = false WHERE id = '${A5}';
  INSERT INTO user_roles VALUES ('${orgAdmin}','org_admin'),('${district}','admin'),('${manager}','manager'),('${superAdmin}','super_admin'),
    ('${crewA2}','team_member'),('${crewA4}','team_member'),('${crewB1}','team_member'),('${smA2}','shift_manager'),('${multi}','team_member');
  INSERT INTO organization_members VALUES ('${orgAdmin}','${orgA}','admin');
  INSERT INTO user_locations VALUES ('${district}','${A1}'),('${district}','${A2}'),('${district}','${A3}'),
    ('${manager}','${A1}'),('${manager}','${A2}'),('${crewA2}','${A2}'),('${crewA4}','${A4}'),('${crewB1}','${B1}'),('${smA2}','${A2}'),
    ('${multi}','${A1}'),('${multi}','${A2}'),('${multi}','${A3}'),('${superAdmin}','${A1}');
  INSERT INTO announcement_channels VALUES ('${chEveryoneA1}','${A1}',NULL,'everyone',true),('${chManagersA1}','${A1}',NULL,'managers',true);
`;

let commentPoliciesBefore: unknown[] = [];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(LIVE_SCHEMA);
  await db.exec(SEED);
  commentPoliciesBefore = await commentPolicies();
  await db.exec(readFileSync('drizzle/migrations/0149_cross_location_announcements.sql', 'utf8'));
}, 30000);

beforeEach(async () => {
  await root();
  await db.exec('DELETE FROM announcement_reads; DELETE FROM announcement_comments; DELETE FROM announcement_post_locations; DELETE FROM announcement_posts;');
});
afterAll(async () => { await db?.close(); });

describe('0149 posting scope is enforced in the database (Andy 1 + 2)', () => {
  it('org admin can post to every active store in their org; one post, one target row per store', async () => {
    await asUser(orgAdmin);
    const id = await createPost(A1, [A1, A2, A3, A4]);
    await root();
    const t = await db.query<{ location_id: string }>('SELECT location_id FROM announcement_post_locations WHERE post_id = $1 ORDER BY 1', [id]);
    expect(t.rows.map(r => r.location_id)).toEqual([A1, A2, A3, A4]);
    expect(await counts()).toEqual({ posts: 1, targets: 4 });
  });

  it('org admin picking a store from another org rejects the WHOLE post', async () => {
    await asUser(orgAdmin);
    await expect(createPost(A1, [A1, A2, B1])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 0, targets: 0 });
  });

  it('super admin (has access everywhere) still cannot reach across orgs', async () => {
    await asUser(superAdmin);
    await expect(createPost(A1, [A1, B1])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 0, targets: 0 });
  });

  it('district admin can post to their 3 stores', async () => {
    await asUser(district);
    await createPost(A1, [A1, A2, A3]);
    expect(await counts()).toEqual({ posts: 1, targets: 3 });
  });

  it('district admin adding a store OUTSIDE their scope (same org) is rejected, nothing saved', async () => {
    await asUser(district);
    await expect(createPost(A1, [A1, A2, A4])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 0, targets: 0 });
  });

  it('district admin cannot post from a home store outside their scope', async () => {
    await asUser(district);
    await expect(createPost(A4, [A4, A1])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 0, targets: 0 });
  });

  it('switched-off stores are rejected', async () => {
    await asUser(orgAdmin);
    await expect(createPost(A1, [A1, A5])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 0, targets: 0 });
  });

  it('manager posts to their single current store only: one store OK (no target rows), two stores rejected', async () => {
    await asUser(manager);
    await createPost(A1, [A1]);
    expect(await counts()).toEqual({ posts: 1, targets: 0 });
    await asUser(manager);
    await expect(createPost(A1, [A1, A2])).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toEqual({ posts: 1, targets: 0 });
  });

  it('direct target inserts follow the same rule (manager / wrong audience / not the author) and rows cannot be edited', async () => {
    await asUser(manager);
    const own = await createPost(A1, [A1]);
    await expect(db.query('INSERT INTO announcement_post_locations(post_id, location_id) VALUES ($1, $2)', [own, A2])).rejects.toMatchObject({ code: '42501' });
    await asUser(district);
    const mgrPost = await createPost(A1, [A1, A2], chManagersA1);
    await expect(db.query("INSERT INTO announcement_post_locations(post_id, location_id, audience_type) VALUES ($1, $2, 'everyone')", [mgrPost, A3])).rejects.toMatchObject({ code: '42501' });
    await asUser(orgAdmin);
    await expect(db.query("INSERT INTO announcement_post_locations(post_id, location_id, audience_type) VALUES ($1, $2, 'managers')", [mgrPost, A4])).rejects.toMatchObject({ code: '42501' });
    await asUser(district);
    await expect(db.query('UPDATE announcement_post_locations SET location_id = $1 WHERE post_id = $2', [A4, mgrPost])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('DELETE FROM announcement_post_locations WHERE post_id = $1', [mgrPost])).rejects.toMatchObject({ code: '42501' });
    await root();
  });

  it('anon cannot call the RPC or read targets', async () => {
    await db.exec('RESET ROLE; SET ROLE anon;');
    await expect(db.query('SELECT create_announcement_post($1::uuid, $2::uuid[])', [A1, arr([A1, A2])])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('SELECT * FROM announcement_post_locations')).rejects.toMatchObject({ code: '42501' });
    await root();
  });
});

describe('0149 read rule: visible only via a target store the viewer has access to (Andy 3)', () => {
  it('team member at a receiving store sees it; untargeted store and other org do not', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2]);
    expect(await visibleTo(crewA2, id)).toBe(true);
    expect(await visibleTo(crewA4, id)).toBe(false);
    expect(await visibleTo(crewB1, id)).toBe(false);
  });

  it('managers-only channel: shift manager at the receiving store sees it, team member does not', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2], chManagersA1);
    expect(await visibleTo(smA2, id)).toBe(true);
    expect(await visibleTo(crewA2, id)).toBe(false);
  });

  it('deleted posts disappear at receiving stores', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2]);
    await root();
    await db.query('UPDATE announcement_posts SET deleted_at = now() WHERE id = $1', [id]);
    expect(await visibleTo(crewA2, id)).toBe(false);
  });

  it('single-store posts are unchanged: home store only', async () => {
    await asUser(manager);
    const id = await createPost(A1, [A1]);
    expect(await visibleTo(multi, id)).toBe(true);
    expect(await visibleTo(crewA2, id)).toBe(false);
  });

  it('receivers can mark seen and read the seen-by list; outsiders cannot mark seen', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2]);
    await asUser(crewA2);
    await db.query('INSERT INTO announcement_reads(user_id, post_id) VALUES ($1, $2)', [crewA2, id]);
    expect((await db.query('SELECT user_id FROM announcement_reads WHERE post_id = $1', [id])).rows).toEqual([{ user_id: crewA2 }]);
    await asUser(crewA4);
    await expect(db.query('INSERT INTO announcement_reads(user_id, post_id) VALUES ($1, $2)', [crewA4, id])).rejects.toMatchObject({ code: '42501' });
    expect((await db.query('SELECT user_id FROM announcement_reads WHERE post_id = $1', [id])).rows).toEqual([]);
    await root();
  });

  it('comment policies are unchanged (not widened); outsiders still see no comments', async () => {
    expect(await commentPolicies()).toEqual(commentPoliciesBefore);
    await asUser(district);
    const id = await createPost(A1, [A1, A2]);
    await root();
    await db.query("INSERT INTO announcement_comments(post_id, author_id, body) VALUES ($1, $2, 'hi')", [id, district]);
    await asUser(crewA4);
    expect((await db.query('SELECT id FROM announcement_comments WHERE post_id = $1', [id])).rows).toEqual([]);
    await asUser(crewB1);
    expect((await db.query('SELECT id FROM announcement_comments WHERE post_id = $1', [id])).rows).toEqual([]);
    await root();
  });
});

describe('0149 notifications dedupe by post, not by store', () => {
  it('a person at 3 receiving stores is listed once; author excluded; untargeted stores excluded', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2, A3]);
    const ids = (await db.query<{ user_id: string }>('SELECT user_id FROM announcement_post_recipients($1)', [id])).rows.map(x => x.user_id);
    expect(ids.filter(x => x === multi)).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(district);
    expect(ids).not.toContain(crewA4);
    expect(ids).not.toContain(crewB1);
    expect(ids).toEqual(expect.arrayContaining([crewA2, smA2, manager, multi]));
    await root();
  });

  it('managers-only targets notify shift manager+ only', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2], chManagersA1);
    const ids = (await db.query<{ user_id: string }>('SELECT user_id FROM announcement_post_recipients($1)', [id])).rows.map(x => x.user_id);
    expect(ids).toContain(smA2);
    expect(ids).not.toContain(crewA2);
    expect(ids).not.toContain(multi);
    await root();
  });

  it('only the author can ask for the recipient list', async () => {
    await asUser(district);
    const id = await createPost(A1, [A1, A2]);
    await asUser(crewA2);
    await expect(db.query('SELECT * FROM announcement_post_recipients($1)', [id])).rejects.toMatchObject({ code: '42501' });
    await root();
  });
});

describe('0149 undo', () => {
  it('re-running is harmless and the undo removes everything 0149 added, leaving the old policies', async () => {
    await db.exec(readFileSync('drizzle/migrations/0149_cross_location_announcements.sql', 'utf8'));
    await db.exec(readFileSync('SHARED_WORKSPACE/undo/0149_cross_location_announcements.down.sql', 'utf8'));
    const left = await db.query("SELECT proname FROM pg_proc WHERE proname IN ('create_announcement_post','announcement_post_recipients','_announcement_target_allowed','_announcement_target_row_ok','_announcement_post_visible_via_targets','_announcement_post_audience','_is_announcement_post_author')");
    expect(left.rows).toEqual([]);
    expect((await db.query("SELECT to_regclass('public.announcement_post_locations')::text AS t")).rows[0]).toEqual({ t: null });
    const pols = (await db.query<{ policyname: string }>("SELECT policyname FROM pg_policies WHERE tablename IN ('announcement_posts','announcement_reads') ORDER BY 1")).rows.map(r => r.policyname);
    expect(pols).toEqual(['Author or admin delete posts', 'Location members create feed posts', 'Posts readable by audience members', 'Users can mark announcements as opened', 'Users can view announcement reads']);
    expect(await commentPolicies()).toEqual(commentPoliciesBefore);
    await db.exec(readFileSync('drizzle/migrations/0149_cross_location_announcements.sql', 'utf8'));
  });
});
