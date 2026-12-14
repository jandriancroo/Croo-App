// @vitest-environment node
// 0147_tablet_mode_toggle on PGlite: admin-only Tablet mode switch on every write path + audit row.
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import {
  sql0147, undo0147, sql0148, undo0148, setup, ORG, STORE, OTHER, DEV, DEV_OLD, DEV_OTHER, TABLET_USER, OWNER, ORGADMIN_ROLE, STORE_ADMIN, MANAGER, ANA, BO, CY, DEE, EVE, FAY, as, svc, on, check, one,
} from './__fixtures__/tabletModeDb';

describe('0147 tablet mode toggle (server-side admin gate + audit)', () => {
  it('defaults to off for every store (punch clock unchanged until an org admin turns it on)', async () => {
    const db = await setup([sql0147]);
    expect(await one(db, 'SELECT tablet_mode_enabled e, tablet_mode_min_pin_length l FROM location_settings')).toEqual({ e: false, l: 4 });
  });

  it('org admins (org owner, org_admin role) can toggle via set_tablet_mode; each change writes one audit row', async () => {
    const db = await setup([sql0147]);
    await as(db, OWNER);
    expect((await one(db, 'SELECT public.set_tablet_mode($1, true) v', [STORE])).v).toBe(true);
    await as(db, ORGADMIN_ROLE);
    await db.query('SELECT public.set_tablet_mode($1, false)', [STORE]);
    await db.exec('RESET ROLE');
    const rows = (await db.query<any>('SELECT location_id, organization_id, setting, changed_by, old_value, new_value, changed_at IS NOT NULL t FROM tablet_mode_audit_log ORDER BY changed_at, new_value DESC')).rows;
    expect(rows).toEqual([
      { location_id: STORE, organization_id: ORG, setting: 'tablet_mode_enabled', changed_by: OWNER, old_value: 'false', new_value: 'true', t: true },
      { location_id: STORE, organization_id: ORG, setting: 'tablet_mode_enabled', changed_by: ORGADMIN_ROLE, old_value: 'true', new_value: 'false', t: true },
    ]);
  });

  it('set_tablet_mode creates the settings row for a store that has none', async () => {
    const db = await setup([sql0147]);
    await as(db, OWNER);
    await db.query('SELECT public.set_tablet_mode($1, true)', [OTHER]);
    await db.exec('RESET ROLE');
    expect((await one(db, 'SELECT tablet_mode_enabled e FROM location_settings WHERE location_id=$1', [OTHER])).e).toBe(true);
    expect((await one(db, "SELECT count(*)::int n FROM tablet_mode_audit_log WHERE location_id=$1 AND old_value IS NULL AND new_value='true'", [OTHER])).n).toBe(1);
  });

  it('store admin, manager and team member are refused by the RPC AND by a direct table write (RLS alone would let the store admin)', async () => {
    const db = await setup([sql0147]);
    for (const u of [STORE_ADMIN, MANAGER, ANA]) {
      await as(db, u);
      await expect(db.query('SELECT public.set_tablet_mode($1, true)', [STORE])).rejects.toThrow(/Only org admins/);
    }
    await as(db, STORE_ADMIN);
    await expect(db.query('UPDATE location_settings SET tablet_mode_enabled = true WHERE location_id=$1', [STORE])).rejects.toThrow(/Only org admins/);
    await expect(db.query('UPDATE location_settings SET tablet_mode_min_pin_length = 6 WHERE location_id=$1', [STORE])).rejects.toThrow(/Only org admins/);
    await expect(db.query('INSERT INTO location_settings(location_id, tablet_mode_enabled) VALUES ($1, true)', [OTHER])).rejects.toThrow(/Only org admins/);
    // The store admin's other settings saves (themes, birthdays) still work exactly as before.
    await db.query("UPDATE location_settings SET birthday_events_enabled = false, punch_clock_background_url = 'x' WHERE location_id=$1", [STORE]);
    await db.exec('RESET ROLE');
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_mode_audit_log')).n).toBe(0);
    expect(await one(db, 'SELECT tablet_mode_enabled e, birthday_events_enabled b FROM location_settings')).toEqual({ e: false, b: false });
  });

  it('anon cannot call set_tablet_mode; the audit log is readable by org admins only and nobody can write it directly', async () => {
    const db = await setup([sql0147]);
    await as(db, OWNER);
    await db.query('SELECT public.set_tablet_mode($1, true)', [STORE]);
    await as(db, '', 'anon');
    await expect(db.query('SELECT public.set_tablet_mode($1, false)', [STORE])).rejects.toThrow(/permission denied/);
    await as(db, MANAGER);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_mode_audit_log')).n).toBe(0);
    await as(db, ORGADMIN_ROLE);
    expect((await one(db, 'SELECT count(*)::int n FROM tablet_mode_audit_log')).n).toBe(1);
    await expect(db.query('INSERT INTO tablet_mode_audit_log(location_id) VALUES (gen_random_uuid())')).rejects.toThrow(/permission denied/);
  });
});

describe('0147 + 0148 are additive and reversible', () => {
  it('0147 alone runs twice and its undo removes it (other settings columns untouched)', async () => {
    const db = await setup([sql0147]);
    await db.exec(sql0147);
    await db.exec('RESET ROLE');
    await db.exec(undo0147);
    expect((await one(db, "SELECT count(*)::int n FROM information_schema.columns WHERE table_name='location_settings' AND column_name LIKE 'tablet_mode%'")).n).toBe(0);
    expect((await one(db, "SELECT count(*)::int n FROM information_schema.columns WHERE table_name='location_settings'")).n).toBe(5);
    expect((await one(db, "SELECT count(*)::int n FROM pg_proc WHERE proname LIKE '%tablet%'")).n).toBe(0);
    await db.exec(sql0147);
  });
});
