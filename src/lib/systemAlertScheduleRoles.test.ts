import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALERT_PAGES, ALERT_PAGE_GROUPS, CUSTOM_PAGE_VALUE, alertAudienceScopeLabel, alertDisplayStatus, alertMinRoleForSave,
  alertPageAccessMismatch, alertShipDescription, findAlertPage, fromDateTimeLocalValue, isAlertScheduled,
  isMissingScheduleRoleColumn, requiredRoleScopeForPage, toDateTimeLocalValue, validateSystemAlertSchedule,
} from './systemAlerts';

const now = new Date('2026-12-20T20:00:00Z');
const future = '2026-12-21T16:00:00Z';
const past = '2026-12-19T16:00:00Z';

describe('role scope helpers (0170)', () => {
  it('saves NULL for Everyone and Only me (test), otherwise the tier', () => {
    expect(alertMinRoleForSave('all', 'everyone')).toBeNull();
    expect(alertMinRoleForSave('all', 'manager')).toBe('manager');
    expect(alertMinRoleForSave('all', 'admin')).toBe('admin');
    expect(alertMinRoleForSave('super_admin', 'admin')).toBeNull();
  });

  it('card label swaps Everyone for the role tier and keeps the location part', () => {
    const stores = [{ id: 'g', name: 'Georgetown' }, { id: 'h', name: 'Hemet' }];
    expect(alertAudienceScopeLabel({ audience: 'all', location_ids: null, min_role: null })).toBe('Everyone · All locations');
    expect(alertAudienceScopeLabel({ audience: 'all', location_ids: ['g', 'h'], min_role: 'manager' }, stores)).toBe('Managers & up · Georgetown, Hemet');
    expect(alertAudienceScopeLabel({ audience: 'all', location_ids: null, min_role: 'admin' })).toBe('Admins & Owners · All locations');
    expect(alertAudienceScopeLabel({ audience: 'super_admin', location_ids: null, min_role: null })).toBe('Only me (test)');
    expect(alertAudienceScopeLabel({ audience: 'all', location_ids: null })).toBe('Everyone · All locations'); // pre-0170 row
  });
});

describe('schedule helpers (0170)', () => {
  it('detects a future scheduled published alert', () => {
    expect(isAlertScheduled({ status: 'published', scheduled_for: future }, now)).toBe(true);
    expect(isAlertScheduled({ status: 'published', scheduled_for: past }, now)).toBe(false);
    expect(isAlertScheduled({ status: 'published', scheduled_for: null }, now)).toBe(false);
    expect(isAlertScheduled({ status: 'draft', scheduled_for: future }, now)).toBe(false);
    expect(alertDisplayStatus({ status: 'published', scheduled_for: future }, now)).toBe('scheduled');
    expect(alertDisplayStatus({ status: 'published', scheduled_for: past }, now)).toBe('published');
    expect(alertDisplayStatus({ status: 'retired', scheduled_for: future }, now)).toBe('retired');
  });

  it('converts datetime-local (local time) to UTC ISO and back', () => {
    const local = '2026-12-21T08:00';
    const iso = fromDateTimeLocalValue(local)!;
    expect(iso).toBe(new Date(2026, 11, 21, 8, 0).toISOString());
    expect(toDateTimeLocalValue(iso)).toBe(local);
    expect(fromDateTimeLocalValue('')).toBeNull();
    expect(toDateTimeLocalValue(null)).toBe('');
  });

  it('rejects a schedule in the past unless it is the unchanged saved value', () => {
    expect(validateSystemAlertSchedule(null, null, now)).toBeNull();
    expect(validateSystemAlertSchedule(future, null, now)).toBeNull();
    expect(validateSystemAlertSchedule(past, null, now)).toMatch(/future/);
    expect(validateSystemAlertSchedule(past, past, now)).toBeNull();
  });

  it('ship confirm says who sees it and when', () => {
    expect(alertShipDescription({ audience: 'all', location_ids: null, min_role: null, scheduled_for: null }, [], now))
      .toBe('Everyone will see this once, the next time they open Dash.');
    const stores = [{ id: 'g', name: 'Georgetown' }];
    const s = alertShipDescription({ audience: 'all', location_ids: ['g'], min_role: 'manager', scheduled_for: future }, stores, now);
    expect(s).toMatch(/^Managers & up assigned to Georgetown will see this once, starting /);
    expect(s).toMatch(/hidden until then/);
    expect(alertShipDescription({ audience: 'all', location_ids: null, min_role: 'admin', scheduled_for: past }, [], now))
      .toBe('Admins & Owners will see this once, the next time they open Dash.');
    expect(alertShipDescription({ audience: 'super_admin' }, [], now)).toMatch(/Only you/);
  });

  it('detects missing 0170 columns', () => {
    expect(isMissingScheduleRoleColumn({ code: 'PGRST204', message: "Could not find the 'min_role' column" })).toBe(true);
    expect(isMissingScheduleRoleColumn({ code: '42703', message: 'column "scheduled_for" does not exist' })).toBe(true);
    expect(isMissingScheduleRoleColumn({ code: '42703', message: 'column "location_ids" does not exist' })).toBe(false);
  });
});

describe('in-app page picker', () => {
  it('every listed page is a real route in App.tsx', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    for (const p of ALERT_PAGES) expect(app.includes(`path="${p.path}"`), p.path).toBe(true);
    expect(new Set(ALERT_PAGES.map(p => p.path)).size).toBe(ALERT_PAGES.length);
    expect(CUSTOM_PAGE_VALUE.startsWith('/')).toBe(false);
  });

  it('groups pages by who can open them', () => {
    const g = (tier: string) => ALERT_PAGE_GROUPS.find(x => x.tier === tier)!.pages.map(p => p.path);
    expect(g('all')).toContain('/my-profile');
    expect(g('shift_manager')).toEqual(['/logbook']);
    expect(g('manager')).toEqual(['/time-tracking', '/schedule-settings']);
    expect(g('admin')).toEqual(['/users']);
    expect(g('org_admin')).toEqual(['/reporting', '/billing']);
  });

  it('finds listed pages, ignoring trailing slash / query / hash', () => {
    expect(findAlertPage('/my-profile')?.label).toBe('My Profile');
    expect(findAlertPage('/my-profile/')?.path).toBe('/my-profile');
    expect(findAlertPage('/schedule?week=1')?.path).toBe('/schedule');
    expect(findAlertPage('https://croohq.com')).toBeNull();
    expect(findAlertPage(null)).toBeNull();
  });

  it('maps page tiers to the minimum role scope', () => {
    expect(requiredRoleScopeForPage(findAlertPage('/my-profile'))).toBe('everyone');
    expect(requiredRoleScopeForPage(findAlertPage('/logbook'))).toBe('manager');
    expect(requiredRoleScopeForPage(findAlertPage('/time-tracking'))).toBe('manager');
    expect(requiredRoleScopeForPage(findAlertPage('/billing'))).toBe('admin');
  });

  it('warns when the linked page needs a higher role than the alert audience', () => {
    const link = (action_value: string, min_role: string | null = null, audience = 'all') => ({ audience, min_role, action_kind: 'link', action_value });
    expect(alertPageAccessMismatch(link('/my-profile'))).toBeNull();
    expect(alertPageAccessMismatch(link('https://example.com'))).toBeNull();
    expect(alertPageAccessMismatch(link('/time-tracking'))?.required).toBe('manager');
    expect(alertPageAccessMismatch(link('/time-tracking', 'manager'))).toBeNull();
    expect(alertPageAccessMismatch(link('/billing'))?.required).toBe('admin');
    expect(alertPageAccessMismatch(link('/billing', 'manager'))?.required).toBe('admin');
    expect(alertPageAccessMismatch(link('/billing', 'admin'))).toBeNull();
    expect(alertPageAccessMismatch(link('/logbook'))?.required).toBe('manager');
    expect(alertPageAccessMismatch(link('/logbook', 'manager'))).toBeNull();
    expect(alertPageAccessMismatch(link('/users', 'manager'))?.required).toBe('admin');
    expect(alertPageAccessMismatch(link('/billing', null, 'super_admin'))).toBeNull();
    expect(alertPageAccessMismatch({ audience: 'all', min_role: null, action_kind: 'theme', action_value: '/billing' })).toBeNull();
  });
});
