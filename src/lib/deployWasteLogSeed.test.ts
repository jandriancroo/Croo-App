import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Deploy Location wizard, step 7: Waste Log is seeded only when the new store doesn't already have it
// (new stores get it from the server-side logbook template, migration 0153).
const src = readFileSync('src/components/settings/DeployLocationWizard.tsx', 'utf8');
const step7 = src.slice(src.indexOf('// 7. Auto-seed default logbook categories'), src.indexOf('refetchLocations();', src.indexOf('// 7. Auto-seed')));

describe('Deploy Location wizard Waste Log seeding', () => {
  it('checks this store for an existing Waste Log before inserting', () => {
    const check = step7.indexOf(".ilike('name', 'Waste Log')");
    const insert = step7.indexOf(".insert({");
    expect(check).toBeGreaterThan(-1);
    expect(step7).toContain(".eq('location_id', locationId)");
    expect(insert).toBeGreaterThan(check);
  });

  it('inserts Waste Log (and its Details field) only when none exists, and stops on a failed check', () => {
    expect(step7).toContain('if (existingWasteError) throw existingWasteError;');
    const guard = step7.indexOf('if (!existingWaste || existingWaste.length === 0) {');
    const insert = step7.indexOf(".from('logbook_categories').insert({");
    const field = step7.indexOf(".from('logbook_fields').insert({");
    expect(guard).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(guard);
    expect(field).toBeGreaterThan(insert);
  });
});
