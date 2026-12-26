import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const insert = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ insert: (row: unknown) => insert(row) }) },
}));

import {
  logChecklistPhotoUpload,
  flushChecklistPhotoLogs,
  safeErrorText,
  checklistPhotoLoggingActive,
  CHECKLIST_PHOTO_LOG_UNTIL,
  CHECKLIST_PHOTO_LOG_TAG,
} from './checklistPhotoUploadLog';

const base = { userId: 'u1', locationId: 's1', submissionId: 'sub1', itemId: 'i1', stage: 'upload' as const, attempt: 4, manualRetry: false };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('checklist photo upload logging', () => {
  beforeEach(() => {
    insert.mockReset();
    insert.mockResolvedValue({ error: null });
    localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });
  afterEach(() => vi.useRealTimers());

  it('writes user, store, submission, item, stage, attempt, error and final flag', async () => {
    logChecklistPhotoUpload({ ...base, outcome: 'final_failure', error: new Error('Upload timed out') });
    await tick();
    expect(insert).toHaveBeenCalledTimes(1);
    const row = insert.mock.calls[0][0];
    expect(row).toMatchObject({ tag: CHECKLIST_PHOTO_LOG_TAG, user_id: 'u1', location_id: 's1', submission_id: 'sub1', item_id: 'i1' });
    expect(row.payload).toMatchObject({ stage: 'upload', attempt: 4, outcome: 'final_failure', final: true, error: 'Upload timed out' });
  });

  it('marks recovered retries as not final', async () => {
    logChecklistPhotoUpload({ ...base, outcome: 'recovered_retry', manualRetry: true, error: 'manual retry succeeded' });
    await tick();
    expect(insert.mock.calls[0][0].payload).toMatchObject({ outcome: 'recovered_retry', final: false, manualRetry: true });
  });

  it('keeps entries while offline and sends them later', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    logChecklistPhotoUpload({ ...base, outcome: 'final_failure', error: 'Failed to fetch' });
    await tick();
    expect(insert).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await flushChecklistPhotoLogs();
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0].payload.online).toBe(false);
    await flushChecklistPhotoLogs();
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('queues when the insert fails', async () => {
    insert.mockResolvedValueOnce({ error: { message: 'nope' } });
    logChecklistPhotoUpload({ ...base, outcome: 'final_failure', error: 'x' });
    await tick();
    await flushChecklistPhotoLogs();
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it('never throws when logging breaks', async () => {
    insert.mockImplementation(() => { throw new Error('boom'); });
    expect(() => logChecklistPhotoUpload({ ...base, outcome: 'final_failure', error: 'x' })).not.toThrow();
    await expect(flushChecklistPhotoLogs()).resolves.toBeUndefined();
  });

  it('stops logging after the two-week window and clears the queue', async () => {
    expect(checklistPhotoLoggingActive(Date.parse(CHECKLIST_PHOTO_LOG_UNTIL) - 1000)).toBe(true);
    expect(checklistPhotoLoggingActive(Date.parse(CHECKLIST_PHOTO_LOG_UNTIL))).toBe(false);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-10T08:00:01Z'));
    logChecklistPhotoUpload({ ...base, outcome: 'final_failure', error: 'late' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('strips URLs and tokens from error text', () => {
    const t = safeErrorText(new Error('failed https://x.supabase.co/a?token=abc Bearer abc.def eyJhbGciOi.eyJzdWIiOi.sig'));
    expect(t).not.toContain('supabase.co');
    expect(t).not.toContain('abc.def');
    expect(t).not.toContain('eyJzdWIiOi');
  });
});
