import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('npm:luxon@3.7.2', async () => await import('luxon'));
import { finishedSameWeekdayHistory } from '../../supabase/functions/_shared/finishedSameWeekdayHistory';
import { ensureLivingWeek, goalForDate, historyStandIn, loadGoalHistory, runGoalEngine } from '../../supabase/functions/_shared/goalEngine';

type Row = Record<string, any>;

/** Minimal in-memory Supabase stand-in: sales_cache keyed by sale_date, plus closures. */
function fakeDb(opts: { sales?: Row[]; oneOff?: string[]; holidays?: string[]; missingClosures?: boolean }) {
  const rows = new Map<string, Row>((opts.sales ?? []).map(r => [r.sale_date, { ...r }]));
  const writes: Row[] = [];
  const db = {
    rows, writes,
    from(table: string) {
      let op = 'read'; let payload: Row = {}; let ignore = false;
      const filters: Array<(r: Row) => boolean> = [];
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => { if (k !== 'location_id') filters.push(r => r[k] === v); return q; },
        in: (k: string, vs: unknown[]) => { filters.push(r => vs.includes(r[k])); return q; },
        gte: (k: string, v: string) => { filters.push(r => String(r[k]) >= v); return q; },
        lt: (k: string, v: string) => { filters.push(r => String(r[k]) < v); return q; },
        is: (k: string, v: unknown) => { filters.push(r => (r[k] ?? null) === v); return q; },
        or: (expr: string) => {
          const parts = expr.split(',').map(p => p.split('.'));
          filters.push(r => parts.some(([k, o, v]) => {
            const cur = r[k] ?? null;
            if (o === 'is') return cur === null;
            if (o === 'lte') return cur !== null && Number(cur) <= Number(v);
            return false;
          }));
          return q;
        },
        maybeSingle: async () => ({ data: null }),
        upsert: (v: Row, o: { ignoreDuplicates?: boolean }) => { op = 'upsert'; payload = v; ignore = o?.ignoreDuplicates === true; return q; },
        update: (v: Row) => { op = 'update'; payload = v; return q; },
        then: (resolve: (v: unknown) => unknown) => {
          if (table === 'location_integrations') return Promise.resolve(resolve({ data: [{ integration_type: 'clover' }] }));
          if (table === 'goal_engine_runs') return Promise.resolve(resolve({ data: [] }));
          if (table === 'location_settings') return Promise.resolve(resolve({ data: null }));
          if (table === 'location_closures' || table === 'location_holiday_closures') {
            if (opts.missingClosures) return Promise.resolve(resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } }));
            const data = table === 'location_closures'
              ? (opts.oneOff ?? []).map(d => ({ closure_date: d, label: null }))
              : (opts.holidays ?? []).map(k => ({ holiday_key: k }));
            return Promise.resolve(resolve({ data }));
          }
          if (op === 'read') return Promise.resolve(resolve({ data: [...rows.values()].filter(r => filters.every(f => f(r))) }));
          const changed: Row[] = [];
          if (op === 'upsert') {
            const key = String(payload.sale_date); const old = rows.get(key);
            if (!old) { rows.set(key, { ...payload }); writes.push({ ...payload }); changed.push({ sale_date: key }); }
            else if (!ignore) { rows.set(key, { ...old, ...payload }); writes.push({ ...payload }); changed.push({ sale_date: key }); }
          } else {
            for (const [key, row] of rows) if (filters.every(f => f(row))) {
              rows.set(key, { ...row, ...payload }); writes.push({ sale_date: key, ...payload }); changed.push({ sale_date: key });
            }
          }
          return Promise.resolve(resolve({ data: changed }));
        },
      };
      return q;
    },
  };
  return db;
}

// Thursdays before Fri 2026-12-18: Dec 17, Dec 10, Dec 3, Nov 26, Nov 19, Nov 12.
  const weekdays = ['2026-12-16', '2026-12-09', '2026-12-02', '2026-11-25', '2026-12-18', '2026-12-11', '2026-12-04', '2026-11-27',
  '2026-12-19', '2026-12-12', '2026-12-05', '2026-11-28', '2026-12-20', '2026-12-13', '2026-12-06', '2026-11-29',
  '2026-12-21', '2026-12-14', '2026-12-07', '2026-11-30', '2026-12-22', '2026-12-15', '2026-12-08', '2026-12-01'];
const thursdays: Row[] = [
  ['2026-12-17', 1000], ['2026-12-10', 100], ['2026-12-03', 200], ['2026-11-26', 300], ['2026-11-19', 400], ['2026-11-12', 500],
].map(([sale_date, net_sales]) => ({ sale_date, net_sales }));
const history = [...thursdays, ...weekdays.map(d => ({ sale_date: d, net_sales: 300 }))];

describe('store closures in the 4-week same-weekday history', () => {
  it('reaches back past a closed Thursday to get 4 open Thursdays', async () => {
    const open = fakeDb({ sales: thursdays });
    const h1 = await loadGoalHistory(open, 'store', '2026-12-18', ['2026-12-24']);
    const closed = fakeDb({ sales: thursdays, oneOff: ['2026-12-10'] });
    const h2 = await loadGoalHistory(closed, 'store', '2026-12-18', ['2026-12-24']);
    const { calculateDailyGoal } = await import('../../supabase/functions/_shared/projections');
    const closedThu = (d: string) => d === '2026-12-10';
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-18'))
      .toEqual(['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26']);
    expect(finishedSameWeekdayHistory('2026-12-24', '2026-12-18', 4, closedThu))
      .toEqual(['2026-12-17', '2026-12-03', '2026-11-26', '2026-11-19']);
    expect(goalForDate('2026-12-24', 'store', h1)).toBe(calculateDailyGoal('2026-12-24', 'store', 400, 0));
    // avg(1000, 200, 300, 400) = 475
    expect(goalForDate('2026-12-24', 'store', h2)).toBe(calculateDailyGoal('2026-12-24', 'store', 475, 0));
  });

  it('a closed Thursday with $0 sales does not drag the average and a ticked holiday counts as closed', async () => {
    const sales = thursdays.map(r => r.sale_date === '2026-11-26' ? { ...r, net_sales: 0 } : r);
    // Thanksgiving 2026 is Thu Nov 26.
    const db = fakeDb({ sales, holidays: ['thanksgiving'] });
    const h = await loadGoalHistory(db, 'store', '2026-12-18', ['2026-12-24']);
    const { calculateDailyGoal } = await import('../../supabase/functions/_shared/projections');
    // avg(Dec 17 1000, Dec 10 100, Dec 3 200, Nov 19 400) = 425; Nov 26 skipped, Nov 12 steps in.
    expect(goalForDate('2026-12-24', 'store', h)).toBe(calculateDailyGoal('2026-12-24', 'store', 425, 0));
  });

  it('missing closure tables behave as no closures', async () => {
    const a = await loadGoalHistory(fakeDb({ sales: thursdays }), 'store', '2026-12-18', ['2026-12-24']);
    const b = await loadGoalHistory(fakeDb({ sales: thursdays, missingClosures: true }), 'store', '2026-12-18', ['2026-12-24']);
    expect(goalForDate('2026-12-24', 'store', b)).toBe(goalForDate('2026-12-24', 'store', a));
  });
});

describe('store closures when writing projections', () => {
  it('nightly run writes no living or planning projection on a closed day', async () => {
    // Monday 2026-12-21; close Thu Dec 24 (one-off) and Fri Dec 25 (ticked Christmas).
    const db = fakeDb({ sales: history, oneOff: ['2026-12-24'], holidays: ['christmas_day'] });
    await runGoalEngine(db, 'store', { T: '2026-12-21', tz: 'America/Los_Angeles', source: 'tick', writePlanning: true });
    expect(db.rows.get('2026-12-24')?.living_projection ?? null).toBeNull();
    expect(db.rows.get('2026-12-25')?.living_projection ?? null).toBeNull();
    expect(db.rows.get('2026-12-24')?.initial_projection ?? null).toBeNull();
    expect(db.rows.get('2026-12-25')?.initial_projection ?? null).toBeNull();
    expect(db.writes.some(w => w.sale_date === '2026-12-24' || w.sale_date === '2026-12-25')).toBe(false);
    expect(Number(db.rows.get('2026-12-23')?.living_projection)).toBeGreaterThan(0);
    expect(Number(db.rows.get('2026-12-28')?.initial_projection)).toBeGreaterThan(0);
  });

  it('ensure does not backfill a closed day', async () => {
    const db = fakeDb({ sales: history, oneOff: ['2026-12-31'] });
    await runGoalEngine(db, 'store', { T: '2026-12-21', tz: 'America/Los_Angeles', source: 'ensure',
      writePlanning: false, onlyNullLiving: true, livingStart: '2026-12-28', horizonEnd: '2027-01-03' });
    expect(db.rows.has('2026-12-31')).toBe(false);
    expect(Number(db.rows.get('2026-12-30')?.living_projection)).toBeGreaterThan(0);
  });
});

describe('safety net ensure_living on current and future weeks', () => {
  // Friday 2026-12-25 (store-local). Current week Mon Dec 21 .. Sun Dec 27.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-25T20:00:00Z')); });
  afterAll(() => { vi.useRealTimers(); });

  it('current week: fills today..Sunday missing/$0 open days; skips past, closed, and overrides', async () => {
    const db = fakeDb({
      oneOff: ['2026-12-26'],
      sales: [
        ...history,
        { sale_date: '2026-12-21', living_projection: null },     // past Monday
        { sale_date: '2026-12-22', living_projection: null },     // past Tuesday
        { sale_date: '2026-12-23', living_projection: null },     // past Wednesday
        { sale_date: '2026-12-24', living_projection: null },     // past Thursday
        { sale_date: '2026-12-25', living_projection: 0 },        // today $0 -> filled
        { sale_date: '2026-12-27', initial_projection: 444 },     // planning-only day gets living refreshed
      ],
    });
    await ensureLivingWeek(db, 'store', '2026-12-21');
    expect(Number(db.rows.get('2026-12-25')?.living_projection)).toBeGreaterThan(0);
    expect(db.rows.has('2026-12-26')).toBe(false);                 // closed Saturday
    expect(Number(db.rows.get('2026-12-27')?.living_projection)).toBeGreaterThan(0);
    expect(db.rows.get('2026-12-27')?.initial_projection).toBe(444);
    for (const past of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']) {
      expect(db.rows.get(past)?.living_projection ?? null).toBeNull();
    }
    expect(db.writes.every(w => String(w.sale_date) >= '2026-12-25')).toBe(true);
  });

  it('current week: a stale auto goal is recalculated while a manager override stays', async () => {
    const db = fakeDb({ sales: [
      ...history,
      { sale_date: '2026-12-25', living_projection: 777 },
      { sale_date: '2026-12-26', override_projection: 650 },
    ] });
    await ensureLivingWeek(db, 'store', '2026-12-21');
    expect(Number(db.rows.get('2026-12-25')?.living_projection)).toBeGreaterThan(0);
    expect(db.rows.get('2026-12-25')?.living_projection).not.toBe(777);
    expect(db.rows.get('2026-12-26')?.override_projection).toBe(650);
    expect(db.rows.get('2026-12-26')?.living_projection ?? null).toBeNull();
    expect(Number(db.rows.get('2026-12-27')?.living_projection)).toBeGreaterThan(0);
  });

  it('future week: recalculates stale auto living and leaves overrides and closed days alone', async () => {
    const db = fakeDb({
      oneOff: ['2026-12-30'],
      sales: [
        ...history,
        { sale_date: '2026-12-29', living_projection: 0 },
        { sale_date: '2026-12-31', living_projection: 888 },
        { sale_date: '2027-01-01', override_projection: 500 },
      ],
    });
    await ensureLivingWeek(db, 'store', '2026-12-28');
    expect(Number(db.rows.get('2026-12-28')?.living_projection)).toBeGreaterThan(0);
    expect(Number(db.rows.get('2026-12-29')?.living_projection)).toBeGreaterThan(0);
    expect(db.rows.has('2026-12-30')).toBe(false);
    expect(Number(db.rows.get('2026-12-31')?.living_projection)).toBeGreaterThan(0);
    expect(db.rows.get('2026-12-31')?.living_projection).not.toBe(888);
    expect(db.rows.get('2027-01-01')?.override_projection).toBe(500);
    expect(db.rows.get('2027-01-01')?.living_projection ?? null).toBeNull();
    expect(Number(db.rows.get('2027-01-02')?.living_projection)).toBeGreaterThan(0);
    expect(Number(db.rows.get('2027-01-03')?.living_projection)).toBeGreaterThan(0);
    const writesAfterFirst = db.writes.length;
    await ensureLivingWeek(db, 'store', '2026-12-28');
    expect(db.writes.length).toBe(writesAfterFirst);
  });

  it('refuses a past week and a non-Monday', async () => {
    const db = fakeDb({ sales: history });
    await expect(ensureLivingWeek(db, 'store', '2026-12-14')).rejects.toThrow(/current or a future Monday/);
    await expect(ensureLivingWeek(db, 'store', '2026-12-29')).rejects.toThrow(/Monday/);
    expect(db.writes.length).toBe(0);
  });
});

describe('today\'s partial sales never enter projection history', () => {
  it('a later Saturday uses today\'s saved projection, not today\'s partial sales', async () => {
    const db = fakeDb({
      sales: [
        { sale_date: '2026-12-26', net_sales: 8888, living_projection: 3500 },
        { sale_date: '2026-12-19', net_sales: 1000 },
        { sale_date: '2026-12-12', net_sales: 2000 },
        { sale_date: '2026-12-05', net_sales: 3000 },
      ],
    });
    const history = await loadGoalHistory(db, 'store', '2026-12-26', ['2027-01-02']);
    expect(historyStandIn('2026-12-26', history)).toBe(3500);
    const { calculateDailyGoal } = await import('../../supabase/functions/_shared/projections');
    // avg(3500, 1000, 2000, 3000) = 2375; $8,888 partial sales are ignored
    expect(goalForDate('2027-01-02', 'store', history)).toBe(calculateDailyGoal('2027-01-02', 'store', 2375, 0));
    const leaked = { ...history, sales: new Map(history.sales).set('2026-12-26', 8888) };
    expect(goalForDate('2027-01-02', 'store', leaked)).toBe(calculateDailyGoal('2027-01-02', 'store', 2375, 0));
  });

  it('a later Saturday does not fall back to today\'s partial sales when today has no projection', async () => {
    const db = fakeDb({
      sales: [
        { sale_date: '2026-12-26', net_sales: 8888 },
        { sale_date: '2026-12-19', net_sales: 1000 },
        { sale_date: '2026-12-12', net_sales: 2000 },
        { sale_date: '2026-12-05', net_sales: 3000 },
      ],
    });
    const history = await loadGoalHistory(db, 'store', '2026-12-26', ['2027-01-02']);
    expect(historyStandIn('2026-12-26', history)).toBe(0);
    const { calculateDailyGoal } = await import('../../supabase/functions/_shared/projections');
    // avg(1000, 2000, 3000) = 2000; today is excluded rather than using $8,888
    expect(goalForDate('2027-01-02', 'store', history)).toBe(calculateDailyGoal('2027-01-02', 'store', 2000, 0));
  });

  it('after the store-local day finishes, that Saturday uses actual sales', async () => {
    const db = fakeDb({
      sales: [
        { sale_date: '2026-12-26', net_sales: 8888, living_projection: 3500 },
        { sale_date: '2026-12-19', net_sales: 1000 },
        { sale_date: '2026-12-12', net_sales: 2000 },
        { sale_date: '2026-12-05', net_sales: 3000 },
      ],
    });
    const history = await loadGoalHistory(db, 'store', '2026-12-27', ['2027-01-02']);
    expect(historyStandIn('2026-12-26', history)).toBe(8888);
    const { calculateDailyGoal } = await import('../../supabase/functions/_shared/projections');
    expect(goalForDate('2027-01-02', 'store', history)).toBe(calculateDailyGoal('2027-01-02', 'store', 3722, 0));
  });

  it('override wins over living when today is a Goal stand-in', async () => {
    const db = fakeDb({
      sales: [
        { sale_date: '2026-12-26', net_sales: 8888, override_projection: 4100, living_projection: 3500 },
        { sale_date: '2026-12-19', net_sales: 1000 },
        { sale_date: '2026-12-12', net_sales: 2000 },
        { sale_date: '2026-12-05', net_sales: 3000 },
      ],
    });
    const history = await loadGoalHistory(db, 'store', '2026-12-26', ['2027-01-02']);
    expect(historyStandIn('2026-12-26', history)).toBe(4100);
  });
});

