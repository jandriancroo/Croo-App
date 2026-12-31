import { describe, expect, it } from 'vitest';
import { buildMatrix, storeFlag, type MatrixStore } from './storeMatrix';
import { ticketFlag, type OverviewTicket } from './ticketFlag';

const store = (over: Partial<MatrixStore>): MatrixStore => ({
  location_id: 'x', location_name: 'Hemet', brand_name: 'Blaze Pizza', org_name: 'Jo Pizza LLC',
  is_active: true, is_test: false, fresh_kds_active: true, integrations: { qubeyond: true, pfg: true }, ...over,
});

describe('store matrix', () => {
  it('flags a switched-off store whose POS is still on', () => {
    expect(storeFlag(store({ location_name: 'Anaheim', is_active: false, integrations: { qubeyond: true } }))).toBe('Store off, integration still on');
  });
  it('flags an active real store with no POS, not a test store', () => {
    expect(storeFlag(store({ integrations: { pfg: true } }))).toBe('No POS wired');
    expect(storeFlag(store({ is_test: true, integrations: {} }))).toBe('');
  });
  it('groups by brand then org, hides test stores until asked, and counts', () => {
    const stores = [
      store({}),
      store({ location_name: 'Anaheim', org_name: 'HH Blaze Inc', is_active: false, integrations: { qubeyond: true } }),
      store({ location_name: 'Misty Ln', brand_name: 'CrooHQ Subs', org_name: 'Croo Subs LLC', is_test: true, integrations: {} }),
    ];
    const hidden = buildMatrix(stores, false);
    expect(hidden.rows.map((r) => r.kind)).toEqual(['brand', 'org', 'store', 'org', 'store']);
    expect(hidden.totals).toEqual({ brands: 1, orgs: 2, active: 1, inactive: 1, flags: 1 });
    const hemet = hidden.rows[2] as Extract<(typeof hidden.rows)[number], { kind: 'store' }>;
    expect(hemet.cells).toEqual(['on', 'none', 'none', 'none', 'on', 'none', 'on']);
    expect(buildMatrix(stores, true).totals.brands).toBe(2);
  });
});

describe('ticket flags', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  const t = (over: Partial<OverviewTicket>): OverviewTicket => ({
    id: '1', ticket_number: 1, category: 'bug', status: 'open', is_system: false, description: '',
    created_at: '2026-12-29T10:00:00Z', last_message: null, last_message_at: null, last_from_staff: null, ...over,
  });
  it('a person waiting on us needs a reply', () => {
    expect(ticketFlag(t({}), now)?.text).toBe('Needs a reply');
    expect(ticketFlag(t({ last_message_at: '2026-12-27T10:00:00Z', last_from_staff: false }), now)?.text).toBe('Needs a reply · waiting 2d');
  });
  it('we answered and it went quiet for 3+ days', () => {
    expect(ticketFlag(t({ last_message_at: '2026-12-25T10:00:00Z', last_from_staff: true }), now)?.text).toBe('Quiet 4d');
    expect(ticketFlag(t({ last_message_at: '2026-12-28T10:00:00Z', last_from_staff: true }), now)).toBeNull();
  });
  it('system alerts never "need a reply"', () => {
    expect(ticketFlag(t({ is_system: true }), now)).toBeNull();
  });
});
