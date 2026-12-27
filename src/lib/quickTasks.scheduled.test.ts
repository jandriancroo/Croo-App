import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: any[] = [];
const state: any = { inserted: null, invoked: [] };

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: any) => {
        calls.push({ table, row });
        if (table === 'temporary_tasks') state.inserted = row;
        const res: any = { select: () => ({ single: async () => ({ data: { id: 'task-1', ...row }, error: null }) }) };
        res.then = (ok: any) => Promise.resolve({ error: null }).then(ok);
        return res;
      },
    }),
    functions: { invoke: async (name: string, opts: any) => { state.invoked.push({ name, opts }); return { error: null }; } },
  },
}));

import { createStandardQuickTask, isScheduledAhead, QUICK_TASK_DURATIONS } from './quickTasks';

const base = { locationId: 'loc', createdBy: 'mgr', title: 'Shakers', employeeIds: [], roles: ['shift_manager'], duration: '3h' };

describe('scheduled quick tasks', () => {
  beforeEach(() => { calls.length = 0; state.inserted = null; state.invoked = []; });

  it('keeps every existing Visibility Duration option', () => {
    expect(QUICK_TASK_DURATIONS.map((d) => d.label)).toEqual(['1 Hour', '3 Hours', '1 Day', '3 Days', '1 Week', '1 Month', 'Until Complete']);
  });

  it('no start: unchanged immediate behavior, alerts from the browser, expiry from creation', async () => {
    const before = Date.now();
    await createStandardQuickTask({ ...base });
    expect(state.inserted.starts_at).toBeUndefined();
    const exp = new Date(state.inserted.expires_at).getTime();
    expect(exp).toBeGreaterThanOrEqual(before + 3 * 3600_000 - 1000);
    expect(exp).toBeLessThanOrEqual(Date.now() + 3 * 3600_000 + 1000);
    expect(state.invoked).toHaveLength(1);
    expect(state.invoked[0].opts.body.roles).toEqual(['shift_manager']);
  });

  it.each(QUICK_TASK_DURATIONS)('scheduled: $label is counted from the scheduled start', async (opt) => {
    const start = new Date(Date.now() + 26 * 3600_000);
    start.setMilliseconds(0);
    await createStandardQuickTask({ ...base, duration: opt.value, startsAt: start.toISOString() });
    expect(state.inserted.starts_at).toBe(start.toISOString());
    expect(state.inserted.visibility_hours).toBe(opt.hours);
    if (opt.hours === null) expect(state.inserted.expires_at).toBeNull();
    else expect(new Date(state.inserted.expires_at).getTime()).toBe(start.getTime() + opt.hours * 3600_000);
    // No alert from the browser; the server sends it at the start.
    expect(state.invoked).toHaveLength(0);
  });

  it('rejects a past start with a clear message and writes nothing', async () => {
    await expect(createStandardQuickTask({ ...base, startsAt: new Date(Date.now() - 60_000).toISOString() }))
      .rejects.toThrow('Choose a start date and time in the future.');
    expect(calls).toHaveLength(0);
  });

  it('isScheduledAhead only for future starts', () => {
    expect(isScheduledAhead({})).toBe(false);
    expect(isScheduledAhead({ starts_at: null })).toBe(false);
    expect(isScheduledAhead({ starts_at: new Date(Date.now() + 60_000).toISOString() })).toBe(true);
    expect(isScheduledAhead({ starts_at: new Date(Date.now() - 60_000).toISOString() })).toBe(false);
  });
});
