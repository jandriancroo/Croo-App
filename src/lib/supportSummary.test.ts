import { describe, expect, it } from 'vitest';
import { alertStore, attentionFlag, buildSupportSummary, type SummaryTicket } from '../../supabase/functions/_shared/supportSummary';

const now = new Date('2026-12-29T05:00:00Z');
const C = { primary: '#3a8c9b', text: '#0f1215', container: '#f5f4f1' };
const t = (o: Partial<SummaryTicket>): SummaryTicket => ({
  ticket_number: 1, status: 'open', category: 'ui_glitch', description: 'Schedule flickers', created_at: '2026-12-28T20:00:00Z',
  resolved_at: null, is_system: false, from_name: 'Krissy', ...o,
});

describe('buildSupportSummary', () => {
  const tickets: SummaryTicket[] = [
    t({ ticket_number: 101, created_at: '2026-12-28T20:00:00Z' }),                                  // new, open
    t({ ticket_number: 90, created_at: '2026-12-20T20:00:00Z', status: 'in_progress' }),             // old, still open
    t({ ticket_number: 95, created_at: '2026-12-25T20:00:00Z', status: 'resolved', resolved_at: '2026-12-28T22:00:00Z' }), // completed today
    t({ ticket_number: 80, created_at: '2026-12-01T20:00:00Z', status: 'resolved', resolved_at: '2026-12-10T22:00:00Z' }), // old resolved: ignored
    t({ ticket_number: 102, is_system: true, from_name: null, description: 'Hemet — System Alert: nightly maintenance task "sync_pfg_orders" failed', created_at: '2026-12-28T12:00:00Z' }),
    t({ ticket_number: 103, is_system: true, from_name: null, description: 'Hemet — System Alert: task failed', created_at: '2026-12-28T13:00:00Z' }),
    t({ ticket_number: 104, is_system: true, from_name: null, description: 'Georgetown - System Alert: PFG token expired', created_at: '2026-12-28T14:00:00Z', status: 'resolved', resolved_at: '2026-12-28T15:00:00Z' }),
    t({ ticket_number: 60, is_system: true, from_name: null, description: 'Hayward — System Alert: old', created_at: '2026-12-10T14:00:00Z' }), // old open alert
  ];
  const s = buildSupportSummary(tickets, now, 'Dec 28, 2026', C);

  it('counts new, completed, open and alerts for the last 24 hours', () => {
    expect(s.counts).toEqual({ newPeople: 1, openPeople: 2, needsAttention: 2, resolvedToday: 2, newAlerts: 3, openAlerts: 3 });
    expect(s.subject).toBe('Support summary · Dec 28, 2026 · 1 new, 2 open (2 need you), 3 alerts');
  });

  it('lists open tickets oldest first and groups alerts by store', () => {
    const html = s.bodyHtml;
    expect(html.indexOf('#SUP-090')).toBeLessThan(html.lastIndexOf('#SUP-101'));
    expect(html).toContain('Hemet: <strong>2</strong>');
    expect(html).toContain('Georgetown: <strong>1</strong>');
    expect(html).not.toContain('#SUP-080');
    expect(html).not.toContain('#SUP-102'); // alerts are counted, not listed one by one
  });

  it('escapes ticket text', () => {
    const x = buildSupportSummary([t({ description: '<script>x</script>' })], now, 'Dec 28', C);
    expect(x.bodyHtml).not.toContain('<script>');
    expect(x.bodyHtml).toContain('&lt;script&gt;');
  });

  it('quiet day still sends a readable email', () => {
    const q = buildSupportSummary([], now, 'Dec 28', C);
    expect(q.subject).toBe('Support summary · Dec 28 · 0 new, 0 open');
    expect(q.bodyHtml).toContain('No new tickets from people.');
  });
});

describe('alertStore', () => {
  it('reads the store name from both dash styles', () => {
    expect(alertStore('Hemet — System Alert: x')).toBe('Hemet');
    expect(alertStore('Virginia St - System Alert: x')).toBe('Virginia St');
    expect(alertStore('[pfg-chain-broken:abc] 🚨 PFG')).toBe('Other');
  });
});

describe('attentionFlag', () => {
  it('flags tickets waiting on support and quiet tickets, not answered or resolved ones', () => {
    expect(attentionFlag(t({ created_at: '2026-12-29T03:00:00Z' }), now)).toBe('Needs a reply');
    expect(attentionFlag(t({ created_at: '2026-12-26T03:00:00Z' }), now)).toBe('Needs a reply · waiting 3d');
    expect(attentionFlag(t({ last_message: { content: 'still broken', created_at: '2026-12-27T04:00:00Z', from_filer: true } }), now)).toBe('Needs a reply · waiting 2d');
    expect(attentionFlag(t({ last_message: { content: 'on it', created_at: '2026-12-28T20:00:00Z', from_filer: false } }), now)).toBeNull();
    expect(attentionFlag(t({ last_message: { content: 'on it', created_at: '2026-12-24T20:00:00Z', from_filer: false } }), now)).toBe('Quiet 4d');
    expect(attentionFlag(t({ status: 'resolved' }), now)).toBeNull();
  });

  it('flagged tickets come first and show the latest message', () => {
    const s = buildSupportSummary([
      t({ ticket_number: 1, created_at: '2026-12-01T00:00:00Z', last_message: { content: 'fixed?', created_at: '2026-12-28T20:00:00Z', from_filer: false } }),
      t({ ticket_number: 2, created_at: '2026-12-27T00:00:00Z' }),
    ], now, 'Dec 28', C);
    expect(s.bodyHtml.indexOf('#SUP-002')).toBeLessThan(s.bodyHtml.indexOf('#SUP-001'));
    expect(s.bodyHtml).toContain('Latest from support: “fixed?”');
    expect(s.bodyHtml).toContain('No replies yet.');
  });
});
