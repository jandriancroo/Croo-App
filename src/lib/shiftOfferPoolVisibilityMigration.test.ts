// @vitest-environment node
// Pool shift offer fix: shift_offers SELECT policy must not look the new row up by id,
// or INSERT ... RETURNING (the app's .insert().select()) fails with
// "new row violates row-level security policy for table \"shift_offers\"".
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = {
  loc: id(1), otherLoc: id(2), sched: id(3), otherSched: id(4),
  s1: id(21), s2: id(22), s3: id(23), s4: id(24), s5: id(25), sOther: id(26),
  lead: id(10), maya: id(11), leo: id(12), mgr: id(13), outsider: id(14),
};
const sql0174 = readFileSync('supabase/migrations/0174_direct_shift_offer.sql', 'utf8');
const fix = readFileSync('supabase/migrations/20261227163000_shift_offer_pool_visibility.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/shift_offer_pool_visibility.down.sql', 'utf8');

async function setup() {
  const db = new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE TABLE test_uid (uid uuid); INSERT INTO test_uid VALUES (NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT uid FROM test_uid $$;
CREATE TABLE profiles (id uuid primary key, full_name text, nickname text, is_active boolean default true);
CREATE TABLE schedules (id uuid PRIMARY KEY, location_id uuid);
CREATE TABLE scheduled_shifts (id uuid PRIMARY KEY, schedule_id uuid, user_id uuid, shift_date date, start_time time, end_time time, template_id uuid);
CREATE TABLE shift_templates (id uuid primary key, position text);
CREATE TABLE user_locations (user_id uuid, location_id uuid);
CREATE TABLE user_roles (user_id uuid, role text);
CREATE TABLE alert_queue (id serial, alert_type text, dedup_key text unique, location_id uuid, payload jsonb);
CREATE TABLE shift_offers (id uuid PRIMARY KEY default gen_random_uuid(), shift_id uuid, offered_by_user_id uuid, claimed_by_user_id uuid, status text default 'available', created_at timestamptz default now(), updated_at timestamptz default now(), approved_at timestamptz, approved_by_user_id uuid, approved_via text);
CREATE TABLE shift_offer_claims (id uuid primary key default gen_random_uuid(), shift_offer_id uuid, user_id uuid);
CREATE FUNCTION has_location_access(u uuid, l uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM user_locations WHERE user_id = u AND location_id = l) $$;
CREATE FUNCTION _is_shift_manager_plus(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = u AND role IN ('manager','general_manager','admin','org_admin','brand_admin','super_admin')) $$;
CREATE FUNCTION _shift_has_started(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
ALTER TABLE shift_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_offer_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view shift offers at their locations" ON shift_offers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can offer their own shifts" ON shift_offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Admins/managers can offer shifts" ON shift_offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Users can claim available offers" ON shift_offers FOR UPDATE USING (status = 'available' AND claimed_by_user_id IS NULL) WITH CHECK (auth.uid() = claimed_by_user_id AND status = 'claimed');
CREATE POLICY "Users can view shift claims at their locations" ON shift_offer_claims FOR SELECT USING (true);
CREATE POLICY "Users can create shift claims" ON shift_offer_claims FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
GRANT ALL ON shift_offers, shift_offer_claims TO anon, authenticated;
GRANT SELECT ON scheduled_shifts, schedules, user_locations, user_roles TO authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT SELECT, UPDATE ON test_uid TO authenticated;
CREATE FUNCTION trg_shift_offer_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'shift_offers' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'available' THEN
      PERFORM _shift_offer_push(NEW.id, 'offered');
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $$;
`);
  await db.exec(sql0174);
  await db.exec(`
INSERT INTO profiles (id, full_name) VALUES ('${ids.lead}','Shift Lead'),('${ids.maya}','Maya Lopez'),('${ids.leo}','Leo Park'),('${ids.mgr}','Manny Manager'),('${ids.outsider}','Olive Other');
INSERT INTO schedules VALUES ('${ids.sched}','${ids.loc}'), ('${ids.otherSched}','${ids.otherLoc}');
INSERT INTO scheduled_shifts VALUES
 ('${ids.s1}','${ids.sched}','${ids.lead}','2026-12-29','10:00','16:00',NULL),
 ('${ids.s2}','${ids.sched}','${ids.maya}','2026-12-29','10:00','16:00',NULL),
 ('${ids.s3}','${ids.sched}','${ids.leo}','2026-12-29','10:00','16:00',NULL),
 ('${ids.s4}','${ids.sched}','${ids.maya}','2026-12-30','10:00','16:00',NULL),
 ('${ids.s5}','${ids.sched}','${ids.leo}','2026-12-30','10:00','16:00',NULL),
 ('${ids.sOther}','${ids.otherSched}','${ids.outsider}','2026-12-29','10:00','16:00',NULL);
INSERT INTO user_locations VALUES ('${ids.lead}','${ids.loc}'),('${ids.maya}','${ids.loc}'),('${ids.leo}','${ids.loc}'),('${ids.mgr}','${ids.loc}'),('${ids.outsider}','${ids.otherLoc}');
INSERT INTO user_roles VALUES ('${ids.lead}','shift_manager'), ('${ids.mgr}','manager');
CREATE TRIGGER shift_offer_push AFTER INSERT OR UPDATE ON shift_offers FOR EACH ROW EXECUTE FUNCTION trg_shift_offer_push();
`);
  return db;
}

const asUser = async (db: PGlite, uid: string) => {
  await db.exec(`SET ROLE authenticated`);
  await db.exec(`UPDATE test_uid SET uid = '${uid}'`);
};
const reset = (db: PGlite) => db.exec(`RESET ROLE`);

async function poolOfferReturning(db: PGlite, uid: string, shift: string, owner: string) {
  await asUser(db, uid);
  try {
    const r = await db.query<{ id: string }>(
      `INSERT INTO shift_offers (shift_id, offered_by_user_id, status) VALUES ('${shift}','${owner}','available') RETURNING id`,
    );
    return { ok: true, id: r.rows[0]?.id, error: '' };
  } catch (e: any) {
    return { ok: false, id: undefined, error: String(e?.message ?? e) };
  } finally {
    await reset(db);
  }
}

async function visibleShiftIds(db: PGlite, uid: string) {
  await asUser(db, uid);
  const r = await db.query<{ shift_id: string }>(`SELECT shift_id FROM shift_offers ORDER BY shift_id`);
  await reset(db);
  return r.rows.map((x) => x.shift_id);
}

describe('shift offer pool visibility fix', () => {
  it('reproduces the bug: after 0174 a pool offer with RETURNING is rejected', async () => {
    const db = await setup();
    const r = await poolOfferReturning(db, ids.lead, ids.s1, ids.lead);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/row-level security policy for table "shift_offers"/);
  }, 60000);

  it('after the fix, owner, shift lead and manager pool offers with RETURNING succeed', async () => {
    const db = await setup();
    await db.exec(fix);
    expect((await poolOfferReturning(db, ids.lead, ids.s1, ids.lead)).ok).toBe(true);
    expect((await poolOfferReturning(db, ids.maya, ids.s2, ids.maya)).ok).toBe(true);
    // manager offers Leo's shift, attributed to the owner
    expect((await poolOfferReturning(db, ids.mgr, ids.s3, ids.leo)).ok).toBe(true);
  }, 60000);

  it('after the fix, unauthorized pool inserts are still rejected', async () => {
    const db = await setup();
    await db.exec(fix);
    // crew member offering someone else's shift
    expect((await poolOfferReturning(db, ids.maya, ids.s1, ids.lead)).ok).toBe(false);
    // shift lead offering someone else's shift (shift leads are not manager+)
    expect((await poolOfferReturning(db, ids.lead, ids.s2, ids.maya)).ok).toBe(false);
    // other store's employee
    expect((await poolOfferReturning(db, ids.outsider, ids.s2, ids.maya)).ok).toBe(false);
    // plain client insert of a direct offer is still blocked
    await asUser(db, ids.maya);
    await expect(
      db.query(`INSERT INTO shift_offers (shift_id, offered_by_user_id, status, offer_target, offered_to_user_id, direct_state) VALUES ('${ids.s2}','${ids.maya}','available','direct','${ids.leo}','pending') RETURNING id`),
    ).rejects.toThrow();
    await reset(db);
  }, 60000);

  it('direct offers still work and stay hidden from other staff and other stores', async () => {
    const db = await setup();
    await db.exec(fix);
    await asUser(db, ids.maya);
    const d = await db.query<{ id: string }>(`SELECT offer_shift_direct('${ids.s2}', '${ids.leo}') id`);
    await reset(db);
    expect(d.rows[0].id).toBeTruthy();
    await asUser(db, ids.lead);
    await expect(db.query(`SELECT offer_shift_direct('${ids.s3}', '${ids.maya}')`)).rejects.toThrow(/owner or a manager/);
    await reset(db);

    expect(await visibleShiftIds(db, ids.leo)).toContain(ids.s2); // recipient
    expect(await visibleShiftIds(db, ids.maya)).toContain(ids.s2); // offerer
    expect(await visibleShiftIds(db, ids.mgr)).toContain(ids.s2); // manager+
    expect(await visibleShiftIds(db, ids.lead)).not.toContain(ids.s2); // other shift lead
    expect(await visibleShiftIds(db, ids.outsider)).not.toContain(ids.s2); // other store
  }, 60000);

  it('visibility matches the 0174 rule for every user, pool and direct', async () => {
    const db = await setup();
    await db.exec(fix);
    expect((await poolOfferReturning(db, ids.lead, ids.s1, ids.lead)).ok).toBe(true);
    await asUser(db, ids.maya);
    await db.query(`SELECT offer_shift_direct('${ids.s2}', '${ids.leo}')`);
    await reset(db);
    await asUser(db, ids.mgr);
    await db.query(`SELECT offer_shift_direct('${ids.s3}', '${ids.maya}')`);
    await reset(db);
    await db.exec(`INSERT INTO shift_offers (shift_id, offered_by_user_id, status) VALUES ('${ids.sOther}','${ids.outsider}','available')`);

    for (const u of [ids.lead, ids.maya, ids.leo, ids.mgr, ids.outsider]) {
      const seen = await visibleShiftIds(db, u);
      const old = await db.query<{ shift_id: string }>(
        `SELECT shift_id FROM shift_offers o WHERE public._can_see_shift_offer(o.id, '${u}') ORDER BY shift_id`,
      );
      expect(seen).toEqual(old.rows.map((x) => x.shift_id));
    }
  }, 60000);

  it('claims and direct history inserts with RETURNING still work (parent offer already exists)', async () => {
    const db = await setup();
    await db.exec(fix);
    const p = await poolOfferReturning(db, ids.lead, ids.s1, ids.lead);
    await asUser(db, ids.maya);
    const c = await db.query(`INSERT INTO shift_offer_claims (shift_offer_id, user_id) VALUES ('${p.id}','${ids.maya}') RETURNING id`);
    const seen = await db.query<{ n: number }>(`SELECT count(*)::int n FROM shift_offer_claims`);
    await reset(db);
    expect(c.rows.length).toBe(1);
    expect(seen.rows[0].n).toBe(1);
  }, 60000);

  it('undo restores the 0174 policy; reapplying the fix works', async () => {
    const db = await setup();
    await db.exec(fix);
    await db.exec(undo);
    const pol = await db.query<{ qual: string }>(`SELECT qual FROM pg_policies WHERE tablename = 'shift_offers' AND cmd = 'SELECT'`);
    expect(pol.rows[0].qual).toContain('_can_see_shift_offer(id');
    expect((await poolOfferReturning(db, ids.lead, ids.s1, ids.lead)).ok).toBe(false);
    await db.exec(fix);
    expect((await poolOfferReturning(db, ids.lead, ids.s1, ids.lead)).ok).toBe(true);
  }, 60000);
});
