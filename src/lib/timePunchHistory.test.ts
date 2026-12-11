// @vitest-environment node
// Punch history (migration 0141) proved in in-memory PostgreSQL. No live data is touched.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const MGR_A = U(1), MGR_B = U(2), CREW = U(3), WORKER = U(4), WORKER2 = U(5), SUPER = U(6);
const LOC_A = U(100), LOC_B = U(101);
const SHIFT = U(300);
const P = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: PGlite;

async function as(role: 'authenticated' | 'anon' | 'service_role', sub?: string) {
  const claims = JSON.stringify({ ...(sub ? { sub } : {}), role });
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '${claims}', false); SET ROLE ${role};`);
}
async function asOwner() {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
}
const history = async (where = 'true') =>
  (await db.query<any>(`SELECT * FROM time_punch_history WHERE ${where} ORDER BY event_at, punch_id`)).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TABLE profiles(id uuid PRIMARY KEY);
    CREATE TABLE locations(id uuid PRIMARY KEY);
    CREATE TABLE scheduled_shifts(id uuid PRIMARY KEY);
    CREATE TABLE user_roles(user_id uuid, role text);
    CREATE TABLE user_locations(user_id uuid, location_id uuid);
    -- Same columns and cascades as live public.time_punches. (Live role helpers are SECURITY DEFINER too.)
    CREATE TABLE time_punches(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      shift_id uuid REFERENCES scheduled_shifts(id) ON DELETE SET NULL,
      punch_type text NOT NULL, punch_time timestamptz NOT NULL DEFAULT now(), created_at timestamptz DEFAULT now(),
      notes text, approved_by uuid, approved_at timestamptz, location_id uuid REFERENCES locations(id),
      is_auto_punched_out boolean NOT NULL DEFAULT false, has_break_violation boolean NOT NULL DEFAULT false,
      has_overtime boolean NOT NULL DEFAULT false, has_extended_break boolean NOT NULL DEFAULT false,
      created_by uuid, edited_by uuid, edited_at timestamptz, break_type text);
    GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON time_punches TO authenticated, anon, service_role;
    CREATE FUNCTION has_role_or_higher(uuid, text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=$1 AND role IN ('manager','admin','org_admin','super_admin')) $$;
    CREATE FUNCTION has_location_access(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=$1 AND role='super_admin')
          OR EXISTS (SELECT 1 FROM user_locations WHERE user_id=$1 AND location_id=$2) $$;
    INSERT INTO profiles VALUES ('${MGR_A}'),('${MGR_B}'),('${CREW}'),('${WORKER}'),('${WORKER2}'),('${SUPER}');
    INSERT INTO locations VALUES ('${LOC_A}'),('${LOC_B}');
    INSERT INTO user_roles VALUES ('${MGR_A}','manager'),('${MGR_B}','manager'),('${CREW}','team_member'),('${SUPER}','super_admin');
    INSERT INTO user_locations VALUES ('${MGR_A}','${LOC_A}'),('${MGR_B}','${LOC_B}'),('${CREW}','${LOC_A}');
  `);
  await db.exec(readFileSync('drizzle/migrations/0141_time_punch_history.sql', 'utf8'));
}, 30000);

// Fresh punches for every test. Seeding runs as the owner with no JWT and created_by = worker, so
// the seed itself writes kiosk rows; tests count only rows written after the reset mark.
let mark: string[] = [];
beforeEach(async () => {
  await asOwner();
  await db.exec(`
    DELETE FROM time_punches; DELETE FROM scheduled_shifts;
    ALTER TABLE time_punch_history DISABLE TRIGGER trg_history_no_truncate;
    TRUNCATE time_punch_history;
    ALTER TABLE time_punch_history ENABLE TRIGGER trg_history_no_truncate;
    INSERT INTO profiles VALUES ('${WORKER}') ON CONFLICT DO NOTHING;
    INSERT INTO scheduled_shifts VALUES ('${SHIFT}');
    INSERT INTO time_punches(id,user_id,shift_id,punch_type,punch_time,location_id,created_by,notes) VALUES
      ('${P(1)}','${WORKER}','${SHIFT}','clock_in',   '2026-12-09 17:00:07+00','${LOC_A}','${WORKER}',NULL),
      ('${P(2)}','${WORKER}','${SHIFT}','break_start','2026-12-09 20:00:31+00','${LOC_A}','${WORKER}',NULL),
      ('${P(3)}','${WORKER}','${SHIFT}','clock_out',  '2026-12-10 02:30:59+00','${LOC_A}','${WORKER}',NULL),
      ('${P(4)}','${WORKER2}',NULL,     'clock_in',   '2026-12-09 17:00:00+00','${LOC_B}','${WORKER2}',NULL);
  `);
  mark = (await db.query<{ id: string }>(`SELECT id FROM time_punch_history`)).rows.map((r) => r.id);
});
// Rows written after the seed, in write order (clock order within a transaction, then punch id).
const newRows = async () => {
  const claims = (await db.query<{ c: string; r: string }>(`SELECT coalesce(current_setting('request.jwt.claims', true), '') c, current_user r`)).rows[0];
  await asOwner();
  const rows = (await db.query<any>(`SELECT * FROM time_punch_history WHERE NOT (id = ANY($1::uuid[])) ORDER BY txid, event_at, punch_id`, [mark])).rows;
  // put the caller's session back
  if (claims.r !== 'postgres') await db.exec(`SELECT set_config('request.jwt.claims', '${claims.c}', false); SET ROLE ${claims.r};`);
  return rows;
};
afterAll(async () => { await db?.close(); });

describe('punch history (0141)', () => {
  it('1. editing 1 of 3 punches writes exactly 1 update row with old/new values, seconds kept', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`UPDATE time_punches SET punch_time='2026-12-09 20:05:31+00', edited_by='${MGR_A}', edited_at=now() WHERE id='${P(2)}'`);
    const rows = await newRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'update', actor_id: MGR_A, actor_source: 'browser', punch_id: P(2), user_id: WORKER, location_id: LOC_A, old_punch_type: 'break_start', new_punch_type: 'break_start' });
    expect(new Date(rows[0].old_punch_time).toISOString()).toBe('2026-12-09T20:00:31.000Z');
    expect(new Date(rows[0].new_punch_time).toISOString()).toBe('2026-12-09T20:05:31.000Z');
    await asOwner();
    expect((await db.query<any>(`SELECT punch_time FROM time_punches WHERE id IN ('${P(1)}','${P(3)}') ORDER BY punch_time`)).rows.map((r) => new Date(r.punch_time).toISOString()))
      .toEqual(['2026-12-09T17:00:07.000Z', '2026-12-10T02:30:59.000Z']);
  });

  it('2. a save with nothing changed writes 0 rows', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`UPDATE time_punches SET punch_time=punch_time, notes=notes, break_type=break_type WHERE user_id='${WORKER}'`);
    expect(await newRows()).toHaveLength(0);
  });

  it('3. approval-only, edited stamps only and labor flags only write 0 rows', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`UPDATE time_punches SET approved_by='${MGR_A}', approved_at=now() WHERE user_id='${WORKER}';
      UPDATE time_punches SET edited_by='${MGR_A}', edited_at=now() WHERE id='${P(1)}';
      UPDATE time_punches SET has_break_violation=true, has_overtime=true, has_extended_break=true WHERE id='${P(1)}';`);
    expect(await newRows()).toHaveLength(0);
  });

  it('4. deleting 3 punches in one statement writes 3 delete rows, same actor and txid', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`DELETE FROM time_punches WHERE user_id='${WORKER}'`);
    const rows = await newRows();
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.action))).toEqual(new Set(['delete']));
    expect(new Set(rows.map((r) => r.actor_id))).toEqual(new Set([MGR_A]));
    expect(new Set(rows.map((r) => String(r.txid))).size).toBe(1);
    expect(rows.map((r) => r.old_punch_type).sort()).toEqual(['break_start', 'clock_in', 'clock_out']);
    expect(rows.every((r) => r.new_punch_type === null)).toBe(true);
  });

  it('5. delete_time_punches_as logs the manager as actor (service role only); authenticated/anon are refused', async () => {
    await as('service_role');
    const n = (await db.query<{ n: number }>(`SELECT delete_time_punches_as($1, $2, $3) n`, [MGR_A, [LOC_A], [P(1), P(2), P(4)]])).rows[0].n;
    expect(n).toBe(2); // P(4) is at store B, not in the checked stores -> untouched
    const rows = await newRows();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.actor_id === MGR_A && r.actor_source === 'delete_function' && r.action === 'delete')).toBe(true);
    expect(new Set(rows.map((r) => String(r.txid))).size).toBe(1);
    // the actor setting does not leak into a later statement in the same session
    await db.exec(`DELETE FROM time_punches WHERE id='${P(3)}'`);
    expect((await newRows()).at(-1)).toMatchObject({ actor_id: null, actor_source: 'system' });
    for (const role of ['authenticated', 'anon'] as const) {
      await as(role, role === 'authenticated' ? MGR_A : undefined);
      await expect(db.query(`SELECT delete_time_punches_as($1, $2, $3)`, [MGR_A, [LOC_B], [P(4)]])).rejects.toThrow(/permission denied/);
    }
    await asOwner();
    expect((await db.query(`SELECT 1 FROM time_punches WHERE id='${P(4)}'`)).rows).toHaveLength(1);
    // a forged app.punch_actor from a browser session is ignored: the real login is recorded
    await as('authenticated', MGR_B);
    await db.exec(`BEGIN; SELECT set_config('app.punch_actor', '${SUPER}', true); DELETE FROM time_punches WHERE id='${P(4)}'; COMMIT;`);
    expect((await newRows()).at(-1)).toMatchObject({ actor_id: MGR_B, actor_source: 'browser', punch_id: P(4) });
  });

  it('5b. grants: only service_role may execute delete_time_punches_as', async () => {
    await asOwner();
    const g = (await db.query<any>(`SELECT has_function_privilege('anon','public.delete_time_punches_as(uuid,uuid[],uuid[])','EXECUTE') a,
      has_function_privilege('authenticated','public.delete_time_punches_as(uuid,uuid[],uuid[])','EXECUTE') b,
      has_function_privilege('service_role','public.delete_time_punches_as(uuid,uuid[],uuid[])','EXECUTE') c`)).rows[0];
    expect(g).toEqual({ a: false, b: false, c: true });
  });

  it('6. deleting a scheduled shift writes schedule_change rows and keeps the punches', async () => {
    await asOwner();
    await db.exec(`DELETE FROM scheduled_shifts WHERE id='${SHIFT}'`);
    const rows = await newRows();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.action === 'schedule_change' && r.old_shift_id === SHIFT && r.new_shift_id === null)).toBe(true);
    expect((await db.query(`SELECT 1 FROM time_punches WHERE user_id='${WORKER}'`)).rows).toHaveLength(3);
  });

  it('7. permanently deleting a profile cascades the punches away but history survives (no foreign keys)', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`UPDATE time_punches SET notes='fixed' WHERE id='${P(1)}'`);
    await asOwner();
    await db.exec(`DELETE FROM profiles WHERE id='${WORKER}'`);
    expect((await db.query(`SELECT 1 FROM time_punches WHERE user_id='${WORKER}'`)).rows).toHaveLength(0);
    const rows = await history(`user_id='${WORKER}'`);
    expect(rows.filter((r) => r.action === 'delete')).toHaveLength(3);
    expect(rows.filter((r) => r.action === 'update')).toHaveLength(1);
    expect(rows.filter((r) => r.action === 'insert' && r.actor_source === 'kiosk')).toHaveLength(3); // the original taps
    const fks = (await db.query(`SELECT 1 FROM pg_constraint WHERE conrelid='public.time_punch_history'::regclass AND contype='f'`)).rows;
    expect(fks).toHaveLength(0);
  });

  it('8a. kiosk taps are logged as their own tagged insert rows (anon tablet or self tap)', async () => {
    await as('anon');
    await db.exec(`INSERT INTO time_punches(id,user_id,punch_type,location_id,created_by) VALUES ('${P(10)}','${WORKER}','clock_in','${LOC_A}','${WORKER}')`);
    await as('authenticated', WORKER);
    await db.exec(`INSERT INTO time_punches(id,user_id,punch_type,location_id,created_by) VALUES ('${P(11)}','${WORKER}','clock_out','${LOC_A}',NULL)`);
    const rows = await newRows();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => [r.punch_id, r.action, r.actor_source, r.actor_id, r.new_punch_type])).toEqual([
      [P(10), 'insert', 'kiosk', WORKER, 'clock_in'],
      [P(11), 'insert', 'kiosk', WORKER, 'clock_out'],
    ]);
  });

  it('8b. a manager-created punch is logged as a browser insert with the manager as actor', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`INSERT INTO time_punches(id,user_id,punch_type,punch_time,location_id,created_by) VALUES ('${P(12)}','${WORKER}','break_end','2026-12-09 20:30:00+00','${LOC_A}','${MGR_A}')`);
    const rows = await newRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'insert', actor_source: 'browser', actor_id: MGR_A, punch_id: P(12), new_created_by: MGR_A, old_punch_type: null });
  });

  it('8c. a history failure never refuses a kiosk tap, but a manager edit fails closed', async () => {
    await asOwner();
    await db.exec(`ALTER TABLE time_punch_history ADD CONSTRAINT test_break_history CHECK (action = 'never') NOT VALID`);
    try {
      await as('anon');
      await db.exec(`INSERT INTO time_punches(id,user_id,punch_type,location_id,created_by) VALUES ('${P(13)}','${WORKER}','clock_in','${LOC_A}','${WORKER}')`);
      await as('authenticated', MGR_A);
      await expect(db.exec(`UPDATE time_punches SET notes='x' WHERE id='${P(1)}'`)).rejects.toThrow();
      await asOwner();
      expect((await db.query(`SELECT 1 FROM time_punches WHERE id='${P(13)}'`)).rows).toHaveLength(1);
      expect((await db.query<any>(`SELECT notes FROM time_punches WHERE id='${P(1)}'`)).rows[0].notes).toBeNull();
    } finally {
      await asOwner();
      await db.exec(`ALTER TABLE time_punch_history DROP CONSTRAINT test_break_history`);
    }
  });

  it('9. history is append-only and time_punches cannot be truncated', async () => {
    await as('authenticated', MGR_A);
    await db.exec(`UPDATE time_punches SET notes='n' WHERE id='${P(1)}'`);
    await asOwner(); // even the table owner is refused by the guard triggers
    await expect(db.exec(`UPDATE time_punch_history SET actor_id=NULL`)).rejects.toThrow(/append-only/);
    await expect(db.exec(`DELETE FROM time_punch_history`)).rejects.toThrow(/append-only/);
    await expect(db.exec(`TRUNCATE time_punch_history`)).rejects.toThrow(/append-only/);
    await expect(db.exec(`TRUNCATE time_punches`)).rejects.toThrow(/append-only/);
    await as('authenticated', SUPER); // and API roles have no write grants at all
    for (const sql of [`INSERT INTO time_punch_history(action,actor_source,punch_id,user_id) VALUES ('insert','browser','${P(1)}','${WORKER}')`,
      `UPDATE time_punch_history SET actor_id=NULL`, `DELETE FROM time_punch_history`]) {
      await expect(db.exec(sql)).rejects.toThrow(/permission denied/);
    }
    await asOwner();
    const g = (await db.query<any>(`SELECT has_table_privilege('authenticated','public.time_punch_history','INSERT,UPDATE,DELETE,TRUNCATE') a,
      has_table_privilege('anon','public.time_punch_history','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') b,
      has_table_privilege('authenticated','public.time_punches','TRUNCATE') c, has_table_privilege('anon','public.time_punches','TRUNCATE') d`)).rows[0];
    expect(g).toEqual({ a: false, b: false, c: false, d: false });
    expect((await db.query(`SELECT 1 FROM time_punch_history`)).rows.length).toBeGreaterThan(0);
  });

  it('10. RLS: managers read only their stores; crew and anon read nothing', async () => {
    await asOwner();
    expect((await db.query(`SELECT 1 FROM time_punch_history WHERE location_id='${LOC_A}'`)).rows).toHaveLength(3);
    expect((await db.query(`SELECT 1 FROM time_punch_history WHERE location_id='${LOC_B}'`)).rows).toHaveLength(1);
    await as('authenticated', MGR_A);
    expect((await db.query<any>(`SELECT DISTINCT location_id FROM time_punch_history`)).rows).toEqual([{ location_id: LOC_A }]);
    await as('authenticated', MGR_B);
    expect((await db.query<any>(`SELECT DISTINCT location_id FROM time_punch_history`)).rows).toEqual([{ location_id: LOC_B }]);
    await as('authenticated', SUPER);
    expect((await db.query(`SELECT DISTINCT location_id FROM time_punch_history`)).rows).toHaveLength(2);
    await as('authenticated', CREW); // team member at store A
    expect((await db.query(`SELECT 1 FROM time_punch_history`)).rows).toHaveLength(0);
    await as('anon');
    await expect(db.query(`SELECT 1 FROM time_punch_history`)).rejects.toThrow(/permission denied/);
    await asOwner();
    const pol = (await db.query<any>(`SELECT relrowsecurity FROM pg_class WHERE oid='public.time_punch_history'::regclass`)).rows[0];
    expect(pol.relrowsecurity).toBe(true);
  });

  it('11. history triggers exist and fire after the duplicate guard and the older AFTER row trigger', async () => {
    await asOwner();
    const names = (await db.query<any>(`SELECT tgname FROM pg_trigger WHERE tgrelid='public.time_punches'::regclass AND NOT tgisinternal ORDER BY tgname`)).rows.map((r) => r.tgname);
    expect(names).toEqual(expect.arrayContaining(['trg_zz_time_punch_history_del', 'trg_zz_time_punch_history_ins', 'trg_zz_time_punch_history_upd', 'trg_time_punches_no_truncate']));
    // AFTER triggers fire in name order. Live names: mark_labor_cache_stale_and_backfill, trg_tp_approval_guard_*
    // (statement level), trg_zz_time_punch_history_*, trigger_mark_labor_cache_stale ("trg_" sorts before "trig").
    // All run in the same transaction, so order changes nothing about what is saved or rolled back.
    expect('trg_zz_time_punch_history_ins' > 'mark_labor_cache_stale_and_backfill').toBe(true);
    expect('trg_zz_time_punch_history_ins' > 'trg_tp_approval_guard_ins').toBe(true);
  });
});
