import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isWrongStoreRecord } from './checklistStoreGuard';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

describe('isWrongStoreRecord', () => {
  it('blocks only when a single-store record belongs to a different selected store', () => {
    expect(isWrongStoreRecord('mullica', 'sewell')).toBe(true);
    expect(isWrongStoreRecord('mullica', 'mullica')).toBe(false);
  });
  it('allows org-wide records (no store) and waits while either side is loading', () => {
    expect(isWrongStoreRecord(null, 'sewell')).toBe(false);
    expect(isWrongStoreRecord(undefined, 'sewell')).toBe(false);
    expect(isWrongStoreRecord('mullica', null)).toBe(false);
    expect(isWrongStoreRecord('mullica', undefined)).toBe(false);
  });
});

describe('CompleteChecklist store guard wiring', () => {
  const src = read('../pages/CompleteChecklist.tsx');
  it('never prefers the selected store over the checklist own store', () => {
    expect(src).not.toContain('currentLocation?.id || checklist?.location_id');
    expect(src.match(/checklist\?\.location_id \|\| currentLocation\?\.id/g)?.length).toBe(10);
  });
  it('redirects to the dashboard and renders nothing on a wrong-store checklist', () => {
    expect(src).toContain("const wrongStore = !loading && !!checklist && isWrongStoreRecord(checklist.location_id, currentLocation?.id);");
    expect(src).toContain("if (wrongStore) navigate('/dashboard', { replace: true });");
    expect(src).toMatch(/if \(wrongStore\) \{\s*return null;\s*\}/);
  });
  it('does not look up or create a submission for a wrong-store checklist', () => {
    const effect = src.slice(src.indexOf('const createDraftSubmission'), src.indexOf('createDraftSubmission();'));
    const guardAt = src.indexOf('if (isWrongStoreRecord(checklist.location_id, currentLocation?.id)) return;');
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(src.indexOf('const createDraftSubmission'));
    expect(effect.length).toBeGreaterThan(0);
  });
});

describe('EditChecklist and SubmissionDetails store guard wiring', () => {
  it('EditChecklist redirects a different store template to the dashboard', () => {
    const src = read('../pages/EditChecklist.tsx');
    expect(src).toContain('isWrongStoreRecord(checklistLocationId, currentLocation?.id)');
    expect(src).toContain("if (wrongStore) navigate('/dashboard', { replace: true });");
    expect(src).toContain('if (wrongStore) return null;');
  });
  it('SubmissionDetails redirects a different store submission to the dashboard', () => {
    const src = read('../pages/SubmissionDetails.tsx');
    expect(src).toContain('isWrongStoreRecord(submission.location_id, currentLocation?.id)');
    expect(src).toContain("if (wrongStore) navigate('/dashboard', { replace: true });");
    expect(src).toContain('if (wrongStore) return null;');
  });
});
