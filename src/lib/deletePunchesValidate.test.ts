import { describe, it, expect, vi } from 'vitest';
import { runDeletePunches, MAX_PUNCH_IDS, type DeletePunchesDeps } from '../../supabase/functions/delete-time-punches/validate';

const LOC_A = '11111111-1111-4111-8111-111111111111';
const LOC_B = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;

function deps(over: Partial<DeletePunchesDeps> & { rows?: { id: string; location_id: string }[]; access?: string[] } = {}) {
  const rows = over.rows ?? [];
  const access = new Set(over.access ?? [LOC_A]);
  const d = {
    isManager: vi.fn(async () => true),
    hasLocationAccess: vi.fn(async (l: string) => access.has(l)),
    lookupPunches: vi.fn(async (ids: string[]) => rows.filter((r) => ids.includes(r.id))),
    deletePunches: vi.fn(async () => {}),
    ...over,
  };
  return d;
}

describe('Fix K: delete-time-punches checks the whole batch before deleting anything', () => {
  it('rejects more than 200 ids', async () => {
    const d = deps();
    const r = await runDeletePunches({ punch_ids: Array.from({ length: MAX_PUNCH_IDS + 1 }, (_, i) => id(i)) }, d);
    expect(r.status).toBe(400);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('rejects a batch with a non-UUID id', async () => {
    const d = deps({ rows: [{ id: id(1), location_id: LOC_A }] });
    const r = await runDeletePunches({ punch_ids: [id(1), "1; drop table"] }, d);
    expect(r.status).toBe(400);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('one id does not exist -> whole batch rejected, nothing deleted', async () => {
    const d = deps({ rows: [{ id: id(1), location_id: LOC_A }] });
    const r = await runDeletePunches({ location_id: LOC_A, punch_ids: [id(1), id(2)] }, d);
    expect(r.status).toBe(404);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('one punch is at a store the caller cannot access -> whole batch rejected, nothing deleted', async () => {
    // Request claims LOC_A, but punch 2 really lives at LOC_B (no access): the claim is not trusted.
    const d = deps({ rows: [{ id: id(1), location_id: LOC_A }, { id: id(2), location_id: LOC_B }], access: [LOC_A] });
    const r = await runDeletePunches({ punch_ids: [id(1), id(2)] }, d);
    expect(r.status).toBe(403);
    expect(d.hasLocationAccess).toHaveBeenCalledWith(LOC_B);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('the location in the request must match every punch\'s own store', async () => {
    const d = deps({ rows: [{ id: id(1), location_id: LOC_B }], access: [LOC_A, LOC_B] });
    const r = await runDeletePunches({ location_id: LOC_A, punch_ids: [id(1)] }, d);
    expect(r.status).toBe(403);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('not a manager -> rejected', async () => {
    const d = deps({ rows: [{ id: id(1), location_id: LOC_A }], isManager: vi.fn(async () => false) });
    const r = await runDeletePunches({ punch_ids: [id(1)] }, d);
    expect(r.status).toBe(403);
    expect(d.deletePunches).not.toHaveBeenCalled();
  });

  it('all valid -> deletes exactly those ids (deduplicated)', async () => {
    const d = deps({ rows: [{ id: id(1), location_id: LOC_A }, { id: id(2), location_id: LOC_A }] });
    const r = await runDeletePunches({ location_id: LOC_A, punch_ids: [id(1), id(2), id(1)] }, d);
    expect(r.status).toBe(200);
    expect(d.deletePunches).toHaveBeenCalledWith([id(1), id(2)], [LOC_A]);
    expect(r.body).toMatchObject({ success: true, deleted: 2 });
  });
});
