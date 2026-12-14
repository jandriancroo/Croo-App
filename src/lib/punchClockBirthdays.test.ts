import { describe, expect, it, vi } from 'vitest';
import { birthdaysOn, birthdayMonthDay, fetchStoreBirthdayRows, type BirthdayClient } from './punchClockBirthdays';

const LOC = 'loc-1';

function chain(result: { data: unknown; error: unknown }) {
  const c: any = {};
  for (const m of ['select', 'eq', 'not', 'in']) c[m] = vi.fn(() => c);
  c.then = (res: any, rej: any) => Promise.resolve(result).then(res, rej);
  return c;
}

function fakeClient(opts: {
  rpc?: { data: unknown; error: unknown };
  userLocations?: { data: unknown; error: unknown };
  profiles?: { data: unknown; error: unknown };
}) {
  const from = vi.fn((table: string) => {
    if (table === 'user_locations') return chain(opts.userLocations ?? { data: [], error: null });
    if (table === 'profiles') return chain(opts.profiles ?? { data: [], error: null });
    throw new Error('unexpected table ' + table);
  });
  const rpc = vi.fn(async () => opts.rpc ?? { data: null, error: { message: 'missing' } });
  return { client: { rpc, from } as unknown as BirthdayClient, rpc, from };
}

describe('birthdaysOn', () => {
  const rows = [
    { id: 'a', display_name: 'Ana Ruiz', birth_month: 12, birth_day: 13 },
    { id: 'b', display_name: 'Bo Li', birth_month: 12, birth_day: 14 },
    { id: 'c', display_name: 'Cy Doe', birth_month: 1, birth_day: 13 },
  ];
  it('keeps only people whose month and day match the store date', () => {
    expect(birthdaysOn(rows, '2026-12-13')).toEqual([{ id: 'a', full_name: 'Ana Ruiz' }]);
  });
  it('rolls over with the date', () => {
    expect(birthdaysOn(rows, '2026-12-14')).toEqual([{ id: 'b', full_name: 'Bo Li' }]);
    expect(birthdaysOn(rows, '2027-01-13')).toEqual([{ id: 'c', full_name: 'Cy Doe' }]);
  });
  it('parses YYYY-MM-DD birthdays', () => {
    expect(birthdayMonthDay('1999-02-28')).toEqual({ month: 2, day: 28 });
    expect(birthdayMonthDay(null)).toBeNull();
    expect(birthdayMonthDay('bad')).toBeNull();
  });
});

describe('fetchStoreBirthdayRows', () => {
  it('paired tablet uses the narrow RPC for its store and never reads user_locations', async () => {
    const rows = [{ id: 'a', first_name: 'Ana', display_name: 'Ana Ruiz', birth_month: 12, birth_day: 13 }];
    const { client, rpc, from } = fakeClient({ rpc: { data: rows, error: null } });
    const out = await fetchStoreBirthdayRows(client, LOC, true);
    expect(rpc).toHaveBeenCalledWith('punch_clock_store_birthdays', { _location_id: LOC });
    expect(from).not.toHaveBeenCalled();
    expect(birthdaysOn(out, '2026-12-13')).toEqual([{ id: 'a', full_name: 'Ana Ruiz' }]);
  });

  it('paired tablet falls back to the old direct read if the RPC is missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { client, rpc, from } = fakeClient({
      rpc: { data: null, error: { message: 'function does not exist' } },
      userLocations: { data: [{ user_id: 'a' }], error: null },
      profiles: { data: [{ id: 'a', full_name: 'Ana Ruiz', birthday: '1990-12-13' }], error: null },
    });
    const out = await fetchStoreBirthdayRows(client, LOC, true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('user_locations');
    expect(out).toEqual([{ id: 'a', display_name: 'Ana Ruiz', birth_month: 12, birth_day: 13 }]);
    warn.mockRestore();
  });

  it('unpaired screen keeps the old user_locations -> profiles read (no RPC)', async () => {
    const { client, rpc } = fakeClient({
      userLocations: { data: [{ user_id: 'a' }, { user_id: 'b' }], error: null },
      profiles: { data: [{ id: 'a', full_name: 'Ana', birthday: '1990-12-13' }, { id: 'b', full_name: 'Bo', birthday: null }], error: null },
    });
    const out = await fetchStoreBirthdayRows(client, LOC, false);
    expect(rpc).not.toHaveBeenCalled();
    expect(out).toEqual([{ id: 'a', display_name: 'Ana', birth_month: 12, birth_day: 13 }]);
  });

  it('empty store -> empty list without reading profiles', async () => {
    const { client, from } = fakeClient({ userLocations: { data: [], error: null } });
    expect(await fetchStoreBirthdayRows(client, LOC, false)).toEqual([]);
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('a read error throws so the screen keeps what it showed', async () => {
    const { client } = fakeClient({ userLocations: { data: null, error: { message: 'denied' } } });
    await expect(fetchStoreBirthdayRows(client, LOC, false)).rejects.toBeTruthy();
  });
});
