import { describe, it, expect, vi } from 'vitest';
import {
  isStorageDuplicateError,
  newChecklistPhotoFileName,
  storedChecklistPhotoName,
  storedChecklistPhotoMatches,
  sameChecklistPhotoScope,
} from './checklistPhotoRetry';

const blob = (s: string, type = 'image/jpeg') => new Blob([s], { type });

function fakeStorage(stored: Record<string, Blob>) {
  const download = vi.fn(async (name: string) =>
    stored[name] ? { data: stored[name], error: null } : { data: null, error: { message: 'Object not found' } });
  return { client: { storage: { from: () => ({ download }) } }, download };
}

describe('checklist photo retry helpers', () => {
  it('recognises duplicate / already exists answers', () => {
    expect(isStorageDuplicateError({ message: 'The resource already exists' })).toBe(true);
    expect(isStorageDuplicateError({ message: 'Duplicate' })).toBe(true);
    expect(isStorageDuplicateError({ message: 'x', statusCode: '409' })).toBe(true);
    expect(isStorageDuplicateError({ message: 'Upload timed out' })).toBe(false);
    expect(isStorageDuplicateError(null)).toBe(false);
  });

  it('makes a unique filename under the user folder', () => {
    const a = newChecklistPhotoFileName('user-1');
    const b = newChecklistPhotoFileName('user-1');
    expect(a).toMatch(/^user-1\/.+\.jpg$/);
    expect(a).not.toBe(b);
  });

  it('uses the .heic name uploadWithRetry stores for HEIC photos', () => {
    expect(storedChecklistPhotoName('u/1.jpg', { type: 'image/heic' })).toBe('u/1.heic');
    expect(storedChecklistPhotoName('u/1.jpg', { type: 'image/jpeg' })).toBe('u/1.jpg');
  });

  it('matches only when the stored file is byte-for-byte the same photo', async () => {
    const { client } = fakeStorage({ 'u/a.jpg': blob('same-photo') });
    expect(await storedChecklistPhotoMatches(client, 'checklist-images', 'u/a.jpg', blob('same-photo'))).toBe(true);
    expect(await storedChecklistPhotoMatches(client, 'checklist-images', 'u/a.jpg', blob('other-photo'))).toBe(false);
    expect(await storedChecklistPhotoMatches(client, 'checklist-images', 'u/a.jpg', blob('same-photO'))).toBe(false);
  });

  it('does not match when the stored file is missing or download fails', async () => {
    const { client } = fakeStorage({});
    expect(await storedChecklistPhotoMatches(client, 'checklist-images', 'u/missing.jpg', blob('x'))).toBe(false);
    const broken = { storage: { from: () => ({ download: async () => { throw new Error('offline'); } }) } };
    expect(await storedChecklistPhotoMatches(broken, 'checklist-images', 'u/a.jpg', blob('x'))).toBe(false);
  });

  it('allows retry only for the same user, store and submission', () => {
    const kept = { userId: 'u1', locationId: 's1', submissionId: 'sub1' };
    expect(sameChecklistPhotoScope(kept, { userId: 'u1', locationId: 's1', submissionId: 'sub1' })).toBe(true);
    expect(sameChecklistPhotoScope(kept, { userId: 'u2', locationId: 's1', submissionId: 'sub1' })).toBe(false);
    expect(sameChecklistPhotoScope(kept, { userId: 'u1', locationId: 's2', submissionId: 'sub1' })).toBe(false);
    expect(sameChecklistPhotoScope(kept, { userId: 'u1', locationId: 's1', submissionId: 'sub2' })).toBe(false);
    expect(sameChecklistPhotoScope({ ...kept, submissionId: null }, { userId: 'u1', locationId: 's1', submissionId: 'sub9' })).toBe(true);
    expect(sameChecklistPhotoScope(kept, { userId: null, locationId: 's1', submissionId: 'sub1' })).toBe(false);
  });
});
