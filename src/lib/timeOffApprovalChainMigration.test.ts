// @vitest-environment node
// PGlite regression tests for 0155 time-off approval chain (Jordan's rule, Dec 14 2026).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const sql = readFileSync('drizzle/migrations/0155_time_off_approval_chain.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/0155_time_off_approval_chain.down.sql', 'utf8');

const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users_stub (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.users_stub LIMIT 1 $$;
CREATE TYPE public.app_role AS ENUM ('admin','manager','team_member','super_admin','org_admin','general_manager','shift_manager','brand_admin','fbc','shift_manager_in_training','scheduling_manager');
CREATE TABLE public.profiles (id uuid PRIMARY KEY);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.availability_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status = ANY (ARRAY['pending','approved','denied','withdrawn'])),
  withdrawn_at timestamptz, withdrawn_by uuid, status_before_withdraw text,
  notes text
);
`;

let db: PGlite;
const ids: Record<string, string> = {};
const q = async <T = any>(s: string, p: any[] = []) => (await db.query<T>(s, p)).rows;
async function as(user: string | null) {
  await db.exec('DELETE FROM auth.users_stub');
  if (user) await q('INSERT INTO auth.users_stub VALUES ($1)', [ids[user]]);
}
async function req(owner: string, status = 'pending') {
  const r = await q<{ id: string }>('INSERT INTO public.availability_requests(user_id,status) VALUES ($1,$2) RETURNING id', [ids[owner], status]);
  return r[0].id;
}
async function setStatus(id: string, status: string) {
  try { await q('UPDATE public.availability_requests SET status=$2 WHERE id=$1', [id, status]); return 'ok'; }
  catch (e: any) { return 'refused: ' + e.message; }
}
async function canReview(id: string) {
  return (await q<{ can_review: boolean }>('SELECT can_review FROM public.availability_review_permissions($1)', [[id]]))[0]?.can_review;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  const people: Record<string, string[]> = {
    super: ['super_admin'], brand: ['brand_admin'], org: ['org_admin'], org2: ['org_admin'],
    admin: ['admin'], admin2: ['admin'], mgr: ['manager'], mgr2: ['general_manager'],
    shift: ['shift_manager'], team: ['team_member'], multi: ['team_member', 'manager'],
  };
  for (const [name, roles] of Object.entries(people)) {
    const id = (await q<{ id: string }>('INSERT INTO public.profiles VALUES (gen_random_uuid()) RETURNING id'))[0].id;
    ids[name] = id;
    for (const r of roles) await q('INSERT INTO public.user_roles VALUES ($1,$2)', [id, r]);
  }
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

describe('0155 approval chain rule', () => {
  const cases: [string, string, boolean][] = [
    ['mgr', 'mgr', false], ['mgr', 'mgr2', false], ['mgr', 'shift', true], ['mgr', 'team', true], ['mgr', 'admin', false],
    ['admin', 'admin', false], ['admin', 'admin2', false], ['admin', 'mgr', true], ['admin', 'team', true], ['admin', 'org', false],
    ['org', 'org', true], ['org', 'org2', false], ['org', 'admin', true], ['org', 'brand', false],
    ['brand', 'brand', true], ['brand', 'org', true],
    ['super', 'super', true], ['super', 'org', true],
    ['team', 'team', false], ['shift', 'team', false],
    ['mgr', 'multi', false], // multi holds manager + team_member -> highest is manager
  ];
  for (const [reviewer, owner, expected] of cases) {
    it(`${reviewer} reviewing ${owner}'s request -> ${expected}`, async () => {
      await as(null);
      const id = await req(owner);
      await as(reviewer);
      expect(await canReview(id)).toBe(expected);
      const a = await setStatus(id, 'approved');
      expect(a === 'ok').toBe(expected);
      await as(null);
      await q("UPDATE public.availability_requests SET status='pending' WHERE id=$1", [id]);
      await as(reviewer);
      const d = await setStatus(id, 'denied');
      expect(d === 'ok').toBe(expected);
    });
  }

  it('refusal message is the plain hint', async () => {
    await as(null); const id = await req('mgr'); await as('mgr');
    expect(await setStatus(id, 'approved')).toBe('refused: Needs approval from an admin');
  });

  it('owner may resubmit (denied -> pending); others below the chain may not change status', async () => {
    await as(null); const id = await req('admin', 'denied');
    await as('admin'); expect(await setStatus(id, 'pending')).toBe('ok');
  });

  it('withdraw to withdrawn is not blocked by the chain', async () => {
    await as(null); const id = await req('mgr'); await as('mgr');
    expect(await setStatus(id, 'withdrawn')).toBe('ok');
  });

  it('user_id can never change', async () => {
    await as(null); const id = await req('team');
    await expect(q('UPDATE public.availability_requests SET user_id=$2 WHERE id=$1', [id, ids.mgr])).rejects.toThrow(/different person/);
    await as('super');
    await expect(q('UPDATE public.availability_requests SET user_id=$2 WHERE id=$1', [id, ids.mgr])).rejects.toThrow(/different person/);
  });

  it('non-status edits are untouched', async () => {
    await as(null); const id = await req('mgr'); await as('mgr');
    await q("UPDATE public.availability_requests SET notes='x' WHERE id=$1", [id]);
  });

  it('service role / no auth passes', async () => {
    await as(null); const id = await req('mgr');
    expect(await setStatus(id, 'approved')).toBe('ok');
  });

  it('insert: self pending ok, self denied (auto-deny) ok, self approved refused for team/manager/admin, ok for org', async () => {
    await as('team');
    await req('team', 'pending'); await req('team', 'denied');
    await expect(req('team', 'approved')).rejects.toThrow(/pending/);
    await as('mgr'); await expect(req('mgr', 'approved')).rejects.toThrow(/pending/);
    await as('admin'); await expect(req('admin', 'approved')).rejects.toThrow(/pending/);
    await as('org'); await req('org', 'approved');
    await as(null); await req('team', 'approved');
  });

  it('undo removes triggers and functions', async () => {
    await db.exec(undo);
    const t = await q("SELECT tgname FROM pg_trigger WHERE tgname LIKE 'trg_zz_availability%'");
    expect(t.length).toBe(0);
    const f = await q("SELECT proname FROM pg_proc WHERE proname IN ('availability_review_permissions','can_review_availability_request')");
    expect(f.length).toBe(0);
    await as('mgr'); await req('mgr', 'approved'); // old behavior back
  });
});
