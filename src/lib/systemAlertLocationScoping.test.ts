import { describe, expect, it } from 'vitest';
import {
  alertDeliveryDescription, alertLocationIds, alertLocationIdsForSave, alertLocationScopeLabel,
  isMissingLocationScopeColumn, validateSystemAlertLocations,
} from './systemAlerts';

const geo = { id: 'g', name: 'Georgetown', organizationName: 'Shayliya One LLC' };
const hemet = { id: 'h', name: 'Hemet', organizationName: 'Jo Pizza LLC' };
const mullica = { id: 'm', name: 'Mullica Hill', organizationName: 'Fun Fresh Fruits, LLC' };
const sewell = { id: 's', name: 'Sewell', organizationName: 'Fun Fresh Fruits, LLC' };
const options = [geo, hemet, mullica, sewell];

describe('System alert location scoping helpers', () => {
  it('treats NULL, missing column and empty as all locations', () => {
    expect(alertLocationIds({ location_ids: null })).toBeNull();
    expect(alertLocationIds({})).toBeNull();
    expect(alertLocationIds({ location_ids: [] })).toBeNull();
    expect(alertLocationIds({ location_ids: ['g'] })).toEqual(['g']);
  });

  it('saves NULL for All locations and for Only me (test)', () => {
    expect(alertLocationIdsForSave('all', 'all', ['g'], options)).toBeNull();
    expect(alertLocationIdsForSave('super_admin', 'specific', ['g'], options)).toBeNull();
  });

  it('saves picked stores de-duplicated in picker order', () => {
    expect(alertLocationIdsForSave('all', 'specific', ['s', 'g', 's', 'm'], options)).toEqual(['g', 'm', 's']);
  });

  it('keeps a saved store that is no longer active in the picker list', () => {
    expect(alertLocationIdsForSave('all', 'specific', ['old', 'h'], options)).toEqual(['h', 'old']);
  });

  it('requires at least one store when Specific locations is chosen', () => {
    expect(validateSystemAlertLocations('all', 'specific', [])).toBe('Pick at least one location, or choose All locations.');
    expect(validateSystemAlertLocations('all', 'specific', ['g'])).toBeNull();
    expect(validateSystemAlertLocations('all', 'all', [])).toBeNull();
    expect(validateSystemAlertLocations('super_admin', 'specific', [])).toBeNull();
  });

  it('labels the scope on admin cards', () => {
    expect(alertLocationScopeLabel({ audience: 'super_admin', location_ids: null }, options)).toBe('Only me (test)');
    expect(alertLocationScopeLabel({ audience: 'all', location_ids: null }, options)).toBe('Everyone · All locations');
    expect(alertLocationScopeLabel({ audience: 'all' }, options)).toBe('Everyone · All locations');
    expect(alertLocationScopeLabel({ audience: 'all', location_ids: ['s', 'g'] }, options)).toBe('Everyone · Sewell, Georgetown');
    expect(alertLocationScopeLabel({ audience: 'all', location_ids: ['g', 'h', 'm', 's'] }, options)).toBe('Everyone · 4 locations');
    expect(alertLocationScopeLabel({ audience: 'all', location_ids: ['g', 'h', 'm', 's'] })).toBe('Everyone · 4 locations');
  });

  it('describes delivery in the ship confirmation', () => {
    expect(alertDeliveryDescription({ audience: 'super_admin', location_ids: null }, options)).toBe('Only you will see this test alert on Dash.');
    expect(alertDeliveryDescription({ audience: 'all', location_ids: null }, options)).toBe('Everyone will see this once when they next open Dash.');
    expect(alertDeliveryDescription({ audience: 'all', location_ids: ['g', 'h'] }, options)).toBe('Everyone assigned to Georgetown, Hemet will see this once when they next open Dash.');
    expect(alertDeliveryDescription({ audience: 'all', location_ids: ['g', 'h', 'm', 's'] }, options)).toBe('Everyone assigned to 4 locations will see this once when they next open Dash.');
  });

  it('recognizes the missing-column error before 0168 is applied', () => {
    expect(isMissingLocationScopeColumn({ code: 'PGRST204', message: "Could not find the 'location_ids' column of 'system_alerts' in the schema cache" })).toBe(true);
    expect(isMissingLocationScopeColumn({ code: '42703', message: 'column "location_ids" does not exist' })).toBe(true);
    expect(isMissingLocationScopeColumn({ code: '42703', message: 'column "other" does not exist' })).toBe(false);
    expect(isMissingLocationScopeColumn(null)).toBe(false);
  });
});
