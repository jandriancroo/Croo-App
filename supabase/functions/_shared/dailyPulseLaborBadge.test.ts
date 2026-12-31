import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  decideLaborBox,
  laborBadgeHtml,
  laborSourceBadge,
  laborSourceFromIntegrations,
  dowOf,
  NO_LABOR_COLLECTED,
  NO_LABOR_PLUGIN,
} from './dailyPulseLaborBadge.ts';

const row = (source: string, h: number, c: number) => ({ source, labor_hours: h, labor_cost: c });

Deno.test('badge labels per source', () => {
  assertEquals(laborSourceBadge('punch_clock'), 'CrooHQ');
  assertEquals(laborSourceBadge('toast'), 'Synced with Toast');
  assertEquals(laborSourceBadge('aloha'), 'Synced with Aloha');
  assertEquals(laborSourceBadge('qubeyond'), 'Synced with Q');
  assertEquals(laborSourceBadge(null), null);
  assertEquals(laborBadgeHtml(null), '');
});

Deno.test('labor_source_for rule from integrations', () => {
  assertEquals(laborSourceFromIntegrations([]), 'punch_clock');
  assertEquals(laborSourceFromIntegrations([{ integration_type: 'qubeyond', is_active: true, credentials: { pull_labor: true } }]), 'qubeyond');
  assertEquals(laborSourceFromIntegrations([{ integration_type: 'qubeyond', is_active: true, credentials: { pull_labor: 'true' } }]), 'qubeyond');
  assertEquals(laborSourceFromIntegrations([{ integration_type: 'qubeyond', is_active: true, credentials: { pull_labor: false } }]), 'punch_clock');
  assertEquals(laborSourceFromIntegrations([{ integration_type: 'qubeyond', is_active: false, credentials: { pull_labor: true } }]), 'punch_clock');
  assertEquals(laborSourceFromIntegrations([{ integration_type: 'pfg', is_active: true, credentials: { pull_labor: true } }]), 'punch_clock');
});

Deno.test('Qu store with Qu hours: number + Synced with Q', () => {
  const d = decideLaborBox({ rows: [row('qubeyond', 34.88, 440.45)], configuredSource: 'qubeyond', usesTimeTracking: false, isClosedDay: false });
  assertEquals(d.badge, 'Synced with Q');
  assertEquals(d.emptyMessage, null);
});

Deno.test('Qu store (pull_labor on) empty open day: No labor data collected + Synced with Q', () => {
  for (const rows of [[], [row('punch_clock', 0, 0)], [row('qubeyond', 0, 0)]]) {
    const d = decideLaborBox({ rows, configuredSource: 'qubeyond', usesTimeTracking: false, isClosedDay: false });
    assertEquals(d.emptyMessage, NO_LABOR_COLLECTED);
    assertEquals(d.badge, 'Synced with Q');
  }
});

Deno.test('punch clock store with labor: CrooHQ; empty open day: No labor data collected', () => {
  assertEquals(decideLaborBox({ rows: [row('punch_clock', 40, 600)], configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false }), { source: 'punch_clock', badge: 'CrooHQ', emptyMessage: null });
  assertEquals(decideLaborBox({ rows: [row('punch_clock', 0, 0)], configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false }).emptyMessage, NO_LABOR_COLLECTED);
});

Deno.test('Toast and Aloha badges', () => {
  assertEquals(decideLaborBox({ rows: [row('toast', 20, 300)], configuredSource: 'toast', usesTimeTracking: false, isClosedDay: false }).badge, 'Synced with Toast');
  assertEquals(decideLaborBox({ rows: [row('aloha', 20, 300)], configuredSource: 'aloha', usesTimeTracking: false, isClosedDay: false }).badge, 'Synced with Aloha');
});

Deno.test('several sources: use the configured one if it has labor, else the one with the labor', () => {
  const rows = [row('punch_clock', 5, 50), row('qubeyond', 30, 400)];
  assertEquals(decideLaborBox({ rows, configuredSource: 'qubeyond', usesTimeTracking: true, isClosedDay: false }).badge, 'Synced with Q');
  assertEquals(decideLaborBox({ rows, configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false }).badge, 'CrooHQ');
  assertEquals(decideLaborBox({ rows: [row('punch_clock', 0, 0), row('toast', 12, 150)], configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false }).badge, 'Synced with Toast');
});

Deno.test('no labor plugin (no POS sync, no time tracking), empty open day: No labor plugin, no badge', () => {
  const d = decideLaborBox({ rows: [], configuredSource: 'punch_clock', usesTimeTracking: false, isClosedDay: false });
  assertEquals(d.emptyMessage, NO_LABOR_PLUGIN);
  assertEquals(d.badge, null);
});

Deno.test('closed day: keeps normal numbers (no empty message) and still badges the source', () => {
  const q = decideLaborBox({ rows: [], configuredSource: 'qubeyond', usesTimeTracking: false, isClosedDay: true });
  assertEquals(q.emptyMessage, null);
  assertEquals(q.badge, 'Synced with Q');
  const p = decideLaborBox({ rows: [row('punch_clock', 0, 0)], configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: true });
  assertEquals(p.emptyMessage, null);
  assertEquals(p.badge, 'CrooHQ');
});

Deno.test('closed day with labor shows the numbers and the badge', () => {
  const d = decideLaborBox({ rows: [row('aloha', 3, 40)], configuredSource: 'aloha', usesTimeTracking: false, isClosedDay: true });
  assertEquals(d, { source: 'aloha', badge: 'Synced with Aloha', emptyMessage: null });
});

Deno.test('hours present but zero cost still counts as labor collected', () => {
  assertEquals(decideLaborBox({ rows: [row('punch_clock', 4, 0)], configuredSource: 'punch_clock', usesTimeTracking: true, isClosedDay: false }).emptyMessage, null);
});

Deno.test('dowOf matches extract(dow) (0 = Sunday)', () => {
  assertEquals(dowOf('2026-12-24'), 4);
  assertEquals(dowOf('2026-12-27'), 0);
});
