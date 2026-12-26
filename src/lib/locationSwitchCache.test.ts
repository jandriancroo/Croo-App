import { describe, expect, it } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { flushStoreScopedQueries, isPreviousStoreQuery, keepPreviousDataForSameStore } from './locationSwitchCache';

const A = 'store-sewell';
const B = 'store-mullica';

describe('flushStoreScopedQueries', () => {
  it('drops the previous store\'s checklist/dashboard caches and keeps auth/user caches', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['dashboard-checklists', A, 'America/New_York'], { checklists: ['sewell'] });
    qc.setQueryData(['checklist-completion', A, '04:00', 'c1'], { c1: 1 });
    qc.setQueryData(['dashboard-widgets', 'u1', A], ['w']);
    qc.setQueryData(['user-checklists', 'u1', true, A], ['c']);
    qc.setQueryData(['some-other-store-cache', { locationId: A }], 1);
    qc.setQueryData(['user-role', 'u1'], 'admin');
    qc.setQueryData(['user-profile', 'u1'], { name: 'K' });
    qc.setQueryData(['location-picker-data', 'u1'], ['x']);
    qc.setQueryData(['dashboard-checklists', B, 'America/New_York'], { checklists: ['mh'] });

    expect(flushStoreScopedQueries(qc, A, B)).toBe(true);

    expect(qc.getQueryData(['dashboard-checklists', A, 'America/New_York'])).toBeUndefined();
    expect(qc.getQueryData(['checklist-completion', A, '04:00', 'c1'])).toBeUndefined();
    expect(qc.getQueryData(['dashboard-widgets', 'u1', A])).toBeUndefined();
    expect(qc.getQueryData(['user-checklists', 'u1', true, A])).toBeUndefined();
    expect(qc.getQueryData(['some-other-store-cache', { locationId: A }])).toBeUndefined();
    // Not store-scoped: untouched.
    expect(qc.getQueryData(['user-role', 'u1'])).toBe('admin');
    expect(qc.getQueryData(['user-profile', 'u1'])).toEqual({ name: 'K' });
    expect(qc.getQueryData(['location-picker-data', 'u1'])).toEqual(['x']);
  });

  it('does nothing when there is no previous store or the store did not change', () => {
    const qc = new QueryClient();
    qc.setQueryData(['dashboard-checklists', A, 'tz'], 1);
    expect(flushStoreScopedQueries(qc, A, A)).toBe(false);
    expect(flushStoreScopedQueries(qc, null, B)).toBe(false);
    expect(flushStoreScopedQueries(qc, undefined, B)).toBe(false);
    expect(qc.getQueryData(['dashboard-checklists', A, 'tz'])).toBe(1);
  });

  it('never clears device / tablet / auth storage keys', () => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('currentLocationId', B);
    localStorage.setItem('sb-auth-token', 'session');
    localStorage.setItem('punch-device-pairing', 'paired');
    sessionStorage.setItem('tablet-session', 'tablet');
    const qc = new QueryClient();
    flushStoreScopedQueries(qc, A, B);
    expect(localStorage.getItem('currentLocationId')).toBe(B);
    expect(localStorage.getItem('sb-auth-token')).toBe('session');
    expect(localStorage.getItem('punch-device-pairing')).toBe('paired');
    expect(sessionStorage.getItem('tablet-session')).toBe('tablet');
  });

  it('prefix match is exact on the first key element', () => {
    expect(isPreviousStoreQuery(['logbook-alerts', 'tz'], null)).toBe(true);
    expect(isPreviousStoreQuery(['user-role', 'u1'], A)).toBe(false);
  });
});

describe('keepPreviousDataForSameStore', () => {
  it('keeps previous data on a same-store refetch but not across stores', () => {
    const keep = keepPreviousDataForSameStore<string[]>(B);
    expect(keep(['old'], { queryKey: ['dashboard-checklists', B, 'tz1'] })).toEqual(['old']);
    expect(keep(['sewell'], { queryKey: ['dashboard-checklists', A, 'tz1'] })).toBeUndefined();
    expect(keep(['sewell'], undefined)).toBeUndefined();
  });

  it('observer shows no previous-store placeholder after the store key changes', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const data: Record<string, string[]> = { [A]: ['Sewell list'], [B]: ['Mullica list'] };
    const mk = (store: string, keep: boolean) => ({
      queryKey: ['dashboard-checklists', store, 'tz'],
      queryFn: () => new Promise<string[]>((res) => setTimeout(() => res(data[store]), 20)),
      placeholderData: keep ? keepPreviousDataForSameStore<string[]>(store) : (prev: string[] | undefined) => prev,
    });
    // Old behavior: previous store's list shows while the new store loads.
    const oldObs = new QueryObserver<string[]>(qc, mk(A, false));
    const unsub = oldObs.subscribe(() => {});
    await new Promise((r) => setTimeout(r, 40));
    oldObs.setOptions(mk(B, false));
    expect(oldObs.getCurrentResult().data).toEqual(['Sewell list']);
    expect(oldObs.getCurrentResult().isPlaceholderData).toBe(true);
    unsub();

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const obs = new QueryObserver<string[]>(qc2, mk(A, true));
    const unsub2 = obs.subscribe(() => {});
    await new Promise((r) => setTimeout(r, 40));
    expect(obs.getCurrentResult().data).toEqual(['Sewell list']);
    obs.setOptions(mk(B, true));
    expect(obs.getCurrentResult().data).toBeUndefined();
    await new Promise((r) => setTimeout(r, 40));
    expect(obs.getCurrentResult().data).toEqual(['Mullica list']);
    unsub2();
  });
});
