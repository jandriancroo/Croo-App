// THE ONE WAY to set a person's role (Dec 14, 2026: one person = one role).
// Used by the Users screen, the employee profile dialog, the schedule role change, Org Admin add,
// user-service invites and utility-service test users. Never "delete everything, then insert" (a silent
// failed delete used to leave a second row) and never a bare insert/upsert (the one-role index refuses a 2nd row).
//
//   no row        -> insert the role
//   one row       -> update it in place (the log_role_change trigger writes the "Role changed" note)
//   several rows  -> keep the row that already has the new role (else the highest one, updated in place),
//                    then delete the others by id
// Every write checks its error AND that a row really changed; anything else throws, so a caller never shows
// "Role updated" when nothing was saved. Plain TS (no Deno / browser imports) so both sides can import it.
import { roleRank } from './appRoles.ts';

type RoleRow = { id: string; role: string };

export interface SetUserRoleResult { role: string; changed: boolean; removedExtraRows: number }

// deno-lint-ignore no-explicit-any
export async function setUserRole(client: any, userId: string, role: string): Promise<SetUserRoleResult> {
  if (!userId || !role) throw new Error('setUserRole: user and role are required');

  const { data, error: readError } = await client.from('user_roles').select('id, role').eq('user_id', userId);
  if (readError) throw new Error(`Could not read the current role: ${readError.message ?? readError}`);
  const rows: RoleRow[] = (data || []).filter((r: RoleRow) => r && r.id && r.role);

  if (!rows.length) {
    const { data: ins, error } = await client.from('user_roles').insert({ user_id: userId, role }).select('id');
    if (error) throw new Error(`Could not save the role: ${error.message ?? error}`);
    if (!ins || ins.length !== 1) throw new Error('Could not save the role: nothing was saved');
    return { role, changed: true, removedExtraRows: 0 };
  }

  const keep = rows.find((r) => r.role === role) ?? [...rows].sort((a, b) => roleRank(a.role) - roleRank(b.role))[0];
  let changed = false;
  if (keep.role !== role) {
    const { data: upd, error } = await client.from('user_roles').update({ role }).eq('id', keep.id).select('id');
    if (error) throw new Error(`Could not save the role: ${error.message ?? error}`);
    if (!upd || upd.length !== 1) throw new Error('Could not save the role: nothing was saved (no permission?)');
    changed = true;
  }

  const extra = rows.filter((r) => r.id !== keep.id).map((r) => r.id);
  if (extra.length) {
    const { data: del, error } = await client.from('user_roles').delete().in('id', extra).select('id');
    if (error) throw new Error(`Role saved, but an old extra role could not be removed: ${error.message ?? error}`);
    if (!del || del.length !== extra.length) throw new Error('Role saved, but an old extra role could not be removed');
    changed = true;
  }
  return { role, changed, removedExtraRows: extra.length };
}
