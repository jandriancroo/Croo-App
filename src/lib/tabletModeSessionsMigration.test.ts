// @vitest-environment node
// 0148_tablet_mode_sessions on PGlite: Open app code check (store scope, clocked-in, role, 3-miss 1-minute
// lock, failure log without the code) and server-side session lifetime (record / end / expiry revoke).
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import {
  sql0147, undo0147, sql0148, undo0148, setup, ORG, STORE, OTHER, DEV, DEV_OLD, DEV_OTHER, TABLET_USER, OWNER, ORGADMIN_ROLE, STORE_ADMIN, MANAGER, ANA, BO, CY, DEE, EVE, FAY, as, svc, on, check, one,
} from './__fixtures__/tabletModeDb';

describe('0148 tablet_session_check_code', () => {
  it('tablet mode off: refused before the code is looked at, and logged', async () => {
    const db = await setup();
    expect(await check(db, DEV, '1111')).toEqual({ status: 'tablet_mode_off' });
    await db.exec('RESET ROLE');
    expect((await one(db, 'SELECT outcome FROM tablet_session_attempts')).outcome).toBe('tablet_mode_off');
  });

  it('ok only for a clocked-in, normal-role person assigned to THIS store and clocked in AT this store', async () => {
    const db = await setup();
    await on(db);
    expect(await check(db, DEV, '1111')).toEqual({ status: 'ok', user_id: ANA, location_id: STORE });
    expect(await check(db, DEV, '2222')).toEqual({ status: 'not_clocked_in' });   // clocked out
    expect(await check(db, DEV, '6666')).toEqual({ status: 'not_clocked_in' });   // on break
    expect(await check(db, DEV, '5555')).toEqual({ status: 'not_clocked_in' });   // clocked in at another store
    expect(await check(db, DEV, '4444')).toEqual({ status: 'role_not_allowed' }); // admin role: no session minted
  });

  it('store scope: a code for someone at another store is a miss here', async () => {
    const db = await setup();
    await on(db);
    expect(await check(db, DEV, '3333')).toEqual({ status: 'miss' });
    await on(db, OTHER);
    expect((await check(db, DEV_OTHER, '3333')).status).toBe('ok');
  });

  it('revoked or unknown tablet: not_paired', async () => {
    const db = await setup();
    await on(db);
    expect(await check(db, DEV_OLD, '1111')).toEqual({ status: 'not_paired' });
    expect(await check(db, '50000000-0000-0000-0000-0000000000ff', '1111')).toEqual({ status: 'not_paired' });
  });

  it('3 wrong codes lock this tablet + store for 1 minute (even the right code is refused); other tablets are unaffected', async () => {
    const db = await setup();
    await on(db);
    await on(db, OTHER);
    expect(await check(db, DEV, '9999')).toEqual({ status: 'miss' });
    expect(await check(db, DEV, '9998')).toEqual({ status: 'miss' });
    expect(await check(db, DEV, '9997')).toEqual({ status: 'locked', retry_after_seconds: 60 });
    const locked = await check(db, DEV, '1111');
    expect(locked.status).toBe('locked');
    expect(locked.retry_after_seconds).toBeGreaterThan(0);
    expect(locked.retry_after_seconds).toBeLessThanOrEqual(60);
    expect((await check(db, DEV_OTHER, '3333')).status).toBe('ok');
    await db.exec("RESET ROLE; UPDATE tablet_session_lockouts SET locked_until = now() - interval '1 second'");
    expect((await check(db, DEV, '1111')).status).toBe('ok');
    await db.exec('RESET ROLE');
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_session_lockouts WHERE device_id=$1', [DEV])).n).toBe(0);
  });

  it('bad format and empty codes count as misses; a 6-digit code is accepted in format (schema-ready) while 4 digits keep working', async () => {
    const db = await setup();
    await on(db);
    expect(await check(db, DEV, 'abcd')).toEqual({ status: 'miss' });
    expect(await check(db, DEV, null)).toEqual({ status: 'miss' });
    await db.exec('RESET ROLE; DELETE FROM tablet_session_lockouts');
    expect((await check(db, DEV, '1111')).status).toBe('ok');
    await db.exec('RESET ROLE');
    await db.query("UPDATE profiles SET employee_pin = '123456' WHERE id = $1", [ANA]);
    expect((await check(db, DEV, '123456')).status).toBe('ok');
  });

  it('every failure is logged with device + store + time, and the code is never stored anywhere', async () => {
    const db = await setup();
    await on(db);
    for (const c of ['9999', '2222', '4444', '1111']) await check(db, DEV, c);
    await db.exec('RESET ROLE');
    const rows = (await db.query<any>('SELECT device_id, location_id, outcome, attempted_at IS NOT NULL t FROM tablet_session_attempts ORDER BY attempted_at')).rows;
    expect(rows.map((r: any) => r.outcome)).toEqual(['miss', 'not_clocked_in', 'role_not_allowed', 'ok']);
    expect(rows.every((r: any) => r.device_id === DEV && r.location_id === STORE && r.t)).toBe(true);
    const cols = (await db.query<any>("SELECT column_name FROM information_schema.columns WHERE table_name IN ('tablet_session_attempts','tablet_session_lockouts','tablet_sessions','tablet_mode_audit_log')")).rows.map((r: any) => r.column_name);
    expect(cols.some((c: string) => /pin|code/i.test(c))).toBe(false);
    const dump = JSON.stringify((await db.query('SELECT * FROM tablet_session_attempts')).rows) + JSON.stringify((await db.query('SELECT * FROM tablet_session_lockouts')).rows);
    for (const c of ['9999', '2222', '4444', '1111']) expect(dump).not.toContain(c);
  });

  it('only service_role can run the check / record / end / expire functions', async () => {
    const db = await setup();
    for (const [u, r] of [[ANA, 'authenticated'], [TABLET_USER, 'authenticated'], ['', 'anon']] as const) {
      await as(db, u, r);
      await expect(db.query('SELECT public.tablet_session_check_code($1, $2)', [DEV, '1111'])).rejects.toThrow(/permission denied/);
      await expect(db.query('SELECT public.tablet_session_record($1, $2, $3, NULL)', [DEV, ANA, STORE])).rejects.toThrow(/permission denied/);
      await expect(db.query('SELECT public.tablet_session_end(gen_random_uuid(), $1, $2)', [ANA, 'idle'])).rejects.toThrow(/permission denied/);
      await expect(db.query('SELECT public.tablet_sessions_expire()')).rejects.toThrow(/permission denied/);
    }
  });
});

describe('0148 tablet sessions (server-side lifetime)', () => {
  const S1 = '60000000-0000-0000-0000-000000000001';
  const S2 = '60000000-0000-0000-0000-000000000002';
  const PHONE = '60000000-0000-0000-0000-000000000009';
  async function withAuthSessions(db: PGlite) {
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO auth.sessions(id, user_id) VALUES ($1,$4),($2,$4),($3,$4)', [S1, S2, PHONE, ANA]);
    await db.query('INSERT INTO auth.refresh_tokens(session_id) VALUES ($1),($2),($3)', [S1, S2, PHONE]);
  }

  it('record pins auth.sessions.not_after to the expiry (refresh stops server-side at expiry)', async () => {
    const db = await setup();
    await withAuthSessions(db);
    await svc(db);
    const rec = (await one(db, 'SELECT public.tablet_session_record($1,$2,$3,$4,1800) r', [DEV, ANA, STORE, S1])).r;
    expect(rec.id).toBeTruthy();
    await db.exec('RESET ROLE');
    const s = await one(db, 'SELECT not_after FROM auth.sessions WHERE id=$1', [S1]);
    expect(new Date(s.not_after).getTime()).toBe(new Date(rec.expires_at).getTime());
    const p = await one(db, 'SELECT not_after FROM auth.sessions WHERE id=$1', [PHONE]);
    expect(p.not_after).toBeNull();
  });

  it('end by the owner revokes that auth session + refresh tokens; the phone session survives; a second end is a no-op', async () => {
    const db = await setup();
    await withAuthSessions(db);
    await svc(db);
    const rec = (await one(db, 'SELECT public.tablet_session_record($1,$2,$3,$4,1800) r', [DEV, ANA, STORE, S1])).r;
    expect((await one(db, 'SELECT public.tablet_session_end($1,$2,$3) v', [rec.id, BO, 'idle'])).v).toBe(false);
    expect((await one(db, 'SELECT public.tablet_session_end($1,$2,$3) v', [rec.id, ANA, 'idle'])).v).toBe(true);
    expect((await one(db, 'SELECT public.tablet_session_end($1,$2,$3) v', [rec.id, ANA, 'exit'])).v).toBe(false);
    await db.exec('RESET ROLE');
    expect((await db.query<any>('SELECT id FROM auth.sessions ORDER BY id')).rows.map((r: any) => r.id)).toEqual([S2, PHONE]);
    expect((await one(db, 'SELECT count(*)::int n FROM auth.refresh_tokens WHERE session_id=$1', [S1])).n).toBe(0);
    expect(await one(db, 'SELECT end_reason, ended_at IS NOT NULL e FROM tablet_sessions')).toEqual({ end_reason: 'idle', e: true });
  });

  it('a new session on the same tablet ends + revokes the earlier one; the expiry sweep revokes expired ones', async () => {
    const db = await setup();
    await withAuthSessions(db);
    await svc(db);
    await db.query('SELECT public.tablet_session_record($1,$2,$3,$4,1800)', [DEV, ANA, STORE, S1]);
    await db.query('SELECT public.tablet_session_record($1,$2,$3,$4,1800)', [DEV, ANA, STORE, S2]);
    await db.exec('RESET ROLE');
    expect((await db.query<any>('SELECT auth_session_id, end_reason FROM tablet_sessions ORDER BY auth_session_id')).rows)
      .toEqual([{ auth_session_id: S1, end_reason: 'replaced' }, { auth_session_id: S2, end_reason: null }]);
    expect((await one(db, 'SELECT count(*)::int n FROM auth.sessions WHERE id=$1', [S1])).n).toBe(0);
    await db.exec("UPDATE tablet_sessions SET expires_at = now() - interval '1 second' WHERE ended_at IS NULL");
    await svc(db);
    expect((await one(db, 'SELECT public.tablet_sessions_expire() n')).n).toBe(1);
    await db.exec('RESET ROLE');
    expect((await db.query<any>('SELECT id FROM auth.sessions')).rows.map((r: any) => r.id)).toEqual([PHONE]);
  });

  it('refuses to record for a tablet at another store or a revoked tablet', async () => {
    const db = await setup();
    await svc(db);
    await expect(db.query('SELECT public.tablet_session_record($1,$2,$3,NULL,1800)', [DEV, ANA, OTHER])).rejects.toThrow(/not paired/);
    await expect(db.query('SELECT public.tablet_session_record($1,$2,$3,NULL,1800)', [DEV_OLD, ANA, STORE])).rejects.toThrow(/not paired/);
  });

  it('employee sees own tablet sessions only; a manager sees none; the org admin sees the store', async () => {
    const db = await setup();
    await svc(db);
    await db.query('SELECT public.tablet_session_record($1,$2,$3,NULL,1800)', [DEV, ANA, STORE]);
    await as(db, ANA);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_sessions')).n).toBe(1);
    await as(db, BO);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_sessions')).n).toBe(0);
    await as(db, MANAGER);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_sessions')).n).toBe(0);
    await as(db, OWNER);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_sessions')).n).toBe(1);
  });
});

describe('0148 is additive and reversible', () => {
  it('runs twice, leaves punches / punch lockouts untouched, and the undo removes everything', async () => {
    const db = await setup();
    const before = JSON.stringify((await db.query('SELECT user_id, location_id, punch_type, punch_time FROM time_punches ORDER BY punch_time')).rows);
    await db.exec(sql0148);
    await on(db);
    await check(db, DEV, '9999');
    await check(db, DEV, '1111');
    await db.exec('RESET ROLE');
    expect(JSON.stringify((await db.query('SELECT user_id, location_id, punch_type, punch_time FROM time_punches ORDER BY punch_time')).rows)).toBe(before);
    expect((await one(db, 'SELECT count(*)::int n FROM punch_pin_lockouts')).n).toBe(0);
    await db.exec(undo0148);
    await db.exec(undo0147);
    expect((await one(db, "SELECT count(*)::int n FROM information_schema.columns WHERE table_name='location_settings' AND column_name LIKE 'tablet_mode%'")).n).toBe(0);
    expect((await one(db, "SELECT count(*)::int n FROM pg_proc WHERE proname LIKE '%tablet%'")).n).toBe(0);
    expect((await one(db, "SELECT count(*)::int n FROM pg_tables WHERE tablename LIKE 'tablet%'")).n).toBe(0);
    await db.exec(sql0147);
    await db.exec(sql0148);
  });
});
