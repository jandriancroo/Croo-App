// @vitest-environment node
// 0154_tablet_open_app_all_roles on PGlite: every role may open the app from a paired punch clock
// (Jordan, Dec 14, 2026). Tablet mode, store scope, clocked-in, lockout and device-login refusal unchanged.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  setup, STORE, OTHER, DEV, TABLET_USER, OWNER, ORGADMIN_ROLE, STORE_ADMIN, MANAGER, ANA, BO, CY, DEE, FAY, as, on, check, one,
} from './__fixtures__/tabletModeDb';

const sql0154 = readFileSync('drizzle/migrations/0154_tablet_open_app_all_roles.sql', 'utf8');
const undo0154 = readFileSync('SHARED_WORKSPACE/undo/0154_tablet_open_app_all_roles.down.sql', 'utf8');

const SUPER = '30000000-0000-0000-0000-000000000005';
const FBC = '30000000-0000-0000-0000-000000000006';
const BRAND = '30000000-0000-0000-0000-000000000007';
const OUTSIDER_ADMIN = '30000000-0000-0000-0000-000000000008'; // admin role, assigned to OTHER only

async function ready() {
  const db = await setup();
  await db.exec('RESET ROLE');
  await db.exec(sql0154);
  // Give the admin-type people codes and clock them in at STORE, assigned to STORE.
  const people: [string, string, string][] = [
    [OWNER, 'org owner', '7001'], [ORGADMIN_ROLE, 'org_admin', '7002'], [STORE_ADMIN, 'admin', '7003'],
    [MANAGER, 'manager', '7004'], [SUPER, 'super_admin', '7005'], [FBC, 'fbc', '7006'], [BRAND, 'brand_admin', '7007'],
  ];
  for (const [id, name, pin] of people) {
    await db.query('INSERT INTO profiles VALUES ($1, $2, $3, true) ON CONFLICT (id) DO UPDATE SET employee_pin = EXCLUDED.employee_pin', [id, name, pin]);
    await db.query('INSERT INTO user_locations VALUES ($1, $2)', [id, STORE]);
    await db.query("INSERT INTO time_punches(user_id, location_id, punch_type, punch_time) VALUES ($1, $2, 'clock_in', now() - interval '1 hour')", [id, STORE]);
  }
  await db.query("INSERT INTO user_roles VALUES ($1, 'super_admin'), ($2, 'fbc'), ($3, 'brand_admin'), ($4, 'admin')", [SUPER, FBC, BRAND, OUTSIDER_ADMIN]);
  await db.query("INSERT INTO profiles VALUES ($1, 'Outsider admin', '7008', true)", [OUTSIDER_ADMIN]);
  await db.query('INSERT INTO user_locations VALUES ($1, $2)', [OUTSIDER_ADMIN, OTHER]);
  await db.query("INSERT INTO time_punches(user_id, location_id, punch_type, punch_time) VALUES ($1, $2, 'clock_in', now() - interval '1 hour')", [OUTSIDER_ADMIN, STORE]);
  return db;
}

describe('0154 Open app for every role', () => {
  it('every role gets ok when clocked in at this store and assigned to it', async () => {
    const db = await ready();
    await on(db);
    const cases: [string, string][] = [
      ['1111', ANA], ['7004', MANAGER], ['7003', STORE_ADMIN], ['7002', ORGADMIN_ROLE], ['7001', OWNER],
      ['7005', SUPER], ['7006', FBC], ['7007', BRAND],
    ];
    for (const [pin, id] of cases) {
      expect(await check(db, DEV, pin)).toEqual({ status: 'ok', user_id: id, location_id: STORE });
    }
  });

  it('tablet mode off still refuses everyone, admins included', async () => {
    const db = await ready();
    expect(await check(db, DEV, '7003')).toEqual({ status: 'tablet_mode_off' });
    expect(await check(db, DEV, '1111')).toEqual({ status: 'tablet_mode_off' });
  });

  it('store access: an admin assigned only to another store is a miss here (store-scoped PIN lookup)', async () => {
    const db = await ready();
    await on(db);
    expect(await check(db, DEV, '7008')).toEqual({ status: 'miss' });
  });

  it('clocked-in, clocked-out and on-break rules unchanged for admins and staff', async () => {
    const db = await ready();
    await on(db);
    expect(await check(db, DEV, '2222')).toEqual({ status: 'not_clocked_in' });
    expect(await check(db, DEV, '6666')).toEqual({ status: 'not_clocked_in' });
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO time_punches(user_id, location_id, punch_type, punch_time) VALUES ($1, $2, 'clock_out', now() - interval '1 minute')", [STORE_ADMIN, STORE]);
    expect(await check(db, DEV, '7003')).toEqual({ status: 'not_clocked_in' });
  });

  it('a tablet (device) login is still refused with role_not_allowed', async () => {
    const db = await ready();
    await on(db);
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO profiles VALUES ($1, 'Tablet', '7009', true)", [TABLET_USER]);
    await db.query('INSERT INTO user_locations VALUES ($1, $2)', [TABLET_USER, STORE]);
    await db.query("INSERT INTO time_punches(user_id, location_id, punch_type, punch_time) VALUES ($1, $2, 'clock_in', now() - interval '1 hour')", [TABLET_USER, STORE]);
    expect(await check(db, DEV, '7009')).toEqual({ status: 'role_not_allowed' });
  });

  it('3 misses still lock this tablet + store for 1 minute', async () => {
    const db = await ready();
    await on(db);
    expect(await check(db, DEV, '9999')).toEqual({ status: 'miss' });
    expect(await check(db, DEV, '9998')).toEqual({ status: 'miss' });
    expect(await check(db, DEV, '9997')).toEqual({ status: 'locked', retry_after_seconds: 60 });
    expect((await check(db, DEV, '7003')).status).toBe('locked');
  });

  it('still service_role only; idempotent; undo restores the 0148 role refusal', async () => {
    const db = await ready();
    await db.exec('RESET ROLE');
    await db.exec(sql0154);
    await on(db);
    expect((await check(db, DEV, '4444')).status).toBe('ok'); // admin role: refused under 0148
    for (const [u, r] of [[ANA, 'authenticated'], ['', 'anon']] as const) {
      await as(db, u, r);
      await expect(db.query('SELECT public.tablet_session_check_code($1, $2)', [DEV, '1111'])).rejects.toThrow(/permission denied/);
    }
    await db.exec('RESET ROLE');
    await db.exec(undo0154);
    await on(db);
    expect(await check(db, DEV, '4444')).toEqual({ status: 'role_not_allowed' });
    expect((await check(db, DEV, '1111')).status).toBe('ok');
  });
});
