import { describe, it, expect } from 'vitest';
import { highestRole, highestRoleByUser, roleRank, APP_ROLE_ORDER } from '../../supabase/functions/_shared/appRoles';
import { setUserRole } from '../../supabase/functions/_shared/userRoleWrite';
import { highestRole as theoHighestRole } from '../../supabase/functions/_shared/theoActions';

describe('highestRole / highestRoleByUser (one shared helper)', () => {
  it('theoActions re-exports the same helper (no duplicate)', () => expect(theoHighestRole).toBe(highestRole));
  it('picks the highest role whatever order the rows come back in', () => {
    expect(highestRole(['team_member', 'shift_manager'])).toBe('shift_manager');
    expect(highestRole(['shift_manager', 'team_member'])).toBe('shift_manager');
    expect(highestRole(['team_member', 'manager', 'admin'])).toBe('admin');
    expect(highestRole(['team_member', 'org_admin'])).toBe('org_admin');
    expect(highestRole([])).toBeNull();
    expect(highestRole([null, undefined, ''])).toBeNull();
  });
  it('same tiers as the database get_user_role (general_manager = manager tier, fbc above org_admin)', () => {
    expect(roleRank('general_manager')).toBe(roleRank('manager'));
    expect(roleRank('fbc')).toBeLessThan(roleRank('org_admin'));
    expect(roleRank('fbc')).toBeGreaterThan(roleRank('brand_admin'));
    expect(roleRank('something_else')).toBe(APP_ROLE_ORDER.length);
  });
  it('maps rows to one highest role per person', () => {
    const m = highestRoleByUser([
      { user_id: 'a', role: 'team_member' }, { user_id: 'a', role: 'org_admin' },
      { user_id: 'b', role: 'manager' }, { user_id: 'b', role: 'team_member' }, { user_id: 'b', role: 'admin' },
      { user_id: 'c', role: 'team_member' }, { user_id: null, role: 'admin' }, { user_id: 'd', role: null },
    ]);
    expect(Object.fromEntries(m)).toEqual({ a: 'org_admin', b: 'admin', c: 'team_member' });
    expect(highestRoleByUser(null).size).toBe(0);
  });
});

// Tiny fake of the supabase query builder: records writes, lets a test force errors / 0-row results.
function fakeClient(rows: { id: string; user_id: string; role: string }[], opts: { failUpdate?: boolean; zeroUpdate?: boolean; zeroDelete?: boolean; failRead?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      expect(table).toBe('user_roles');
      let op = 'select'; let payload: any = null; const filters: [string, string, any][] = [];
      const run = () => {
        const match = (r: any) => filters.every(([k, kind, v]) => kind === 'eq' ? r[k] === v : v.includes(r[k]));
        if (op === 'select') {
          if (opts.failRead) return { data: null, error: { message: 'read failed' } };
          return { data: rows.filter(match).map((r) => ({ id: r.id, role: r.role })), error: null };
        }
        if (op === 'insert') { calls.push(`insert ${payload.role}`); const id = 'new'; rows.push({ id, user_id: payload.user_id, role: payload.role }); return { data: [{ id }], error: null }; }
        if (op === 'update') {
          calls.push(`update ${filters[0][2]} -> ${payload.role}`);
          if (opts.failUpdate) return { data: null, error: { message: 'denied' } };
          if (opts.zeroUpdate) return { data: [], error: null };
          const hit = rows.filter(match); hit.forEach((r) => (r.role = payload.role)); return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        calls.push(`delete ${filters[0][2].join(',')}`);
        if (opts.zeroDelete) return { data: [], error: null };
        const hit = rows.filter(match); hit.forEach((h) => rows.splice(rows.indexOf(h), 1)); return { data: hit.map((r) => ({ id: r.id })), error: null };
      };
      const b: any = {
        select() { return b; }, insert(p: any) { op = 'insert'; payload = p; return b; }, update(p: any) { op = 'update'; payload = p; return b; },
        delete() { op = 'delete'; return b; }, eq(k: string, v: any) { filters.push([k, 'eq', v]); return b; }, in(k: string, v: any[]) { filters.push([k, 'in', v]); return b; },
        then(res: any, rej: any) { return Promise.resolve(run()).then(res, rej); },
      };
      return b;
    },
  };
  return { client, calls, rows };
}

describe('setUserRole (the one role write)', () => {
  it('one row: updates it in place, no delete, no insert', async () => {
    const f = fakeClient([{ id: 'r1', user_id: 'u', role: 'team_member' }]);
    expect(await setUserRole(f.client, 'u', 'manager')).toEqual({ role: 'manager', changed: true, removedExtraRows: 0 });
    expect(f.calls).toEqual(['update r1 -> manager']);
    expect(f.rows).toEqual([{ id: 'r1', user_id: 'u', role: 'manager' }]);
  });
  it('same role: writes nothing', async () => {
    const f = fakeClient([{ id: 'r1', user_id: 'u', role: 'manager' }]);
    expect((await setUserRole(f.client, 'u', 'manager')).changed).toBe(false);
    expect(f.calls).toEqual([]);
  });
  it('no row: inserts', async () => {
    const f = fakeClient([]);
    await setUserRole(f.client, 'u', 'shift_manager');
    expect(f.calls).toEqual(['insert shift_manager']);
  });
  it('two rows (team_member + shift_manager), new role already present: keeps it and removes the extra', async () => {
    const f = fakeClient([{ id: 't', user_id: 'u', role: 'team_member' }, { id: 's', user_id: 'u', role: 'shift_manager' }]);
    expect(await setUserRole(f.client, 'u', 'shift_manager')).toEqual({ role: 'shift_manager', changed: true, removedExtraRows: 1 });
    expect(f.calls).toEqual(['delete t']);
    expect(f.rows.map((r) => r.role)).toEqual(['shift_manager']);
  });
  it('three rows, new role absent: updates the highest row first (never role-less), then deletes the rest', async () => {
    const f = fakeClient([{ id: 't', user_id: 'u', role: 'team_member' }, { id: 'm', user_id: 'u', role: 'manager' }, { id: 'a', user_id: 'u', role: 'admin' }]);
    await setUserRole(f.client, 'u', 'org_admin');
    expect(f.calls).toEqual(['update a -> org_admin', 'delete t,m']);
    expect(f.rows).toEqual([{ id: 'a', user_id: 'u', role: 'org_admin' }]);
  });
  it('failed or 0-row update throws (no false "Role updated") and deletes nothing', async () => {
    const f1 = fakeClient([{ id: 't', user_id: 'u', role: 'team_member' }, { id: 'x', user_id: 'u', role: 'manager' }], { failUpdate: true });
    await expect(setUserRole(f1.client, 'u', 'admin')).rejects.toThrow(/Could not save/);
    expect(f1.calls).toEqual(['update x -> admin']);
    expect(f1.rows).toHaveLength(2);
    const f2 = fakeClient([{ id: 't', user_id: 'u', role: 'team_member' }], { zeroUpdate: true });
    await expect(setUserRole(f2.client, 'u', 'admin')).rejects.toThrow(/nothing was saved/);
  });
  it('0-row delete of the extra row throws', async () => {
    const f = fakeClient([{ id: 't', user_id: 'u', role: 'team_member' }, { id: 's', user_id: 'u', role: 'shift_manager' }], { zeroDelete: true });
    await expect(setUserRole(f.client, 'u', 'shift_manager')).rejects.toThrow(/could not be removed/);
  });
  it('read error throws before any write', async () => {
    const f = fakeClient([], { failRead: true });
    await expect(setUserRole(f.client, 'u', 'admin')).rejects.toThrow(/Could not read/);
    expect(f.calls).toEqual([]);
  });
});
