/**
 * Checklist photo retry helpers (master list section 6 #1, small fix).
 *
 * A checklist photo keeps ONE storage filename for its first try and every
 * manual Retry of that same photo. If an earlier attempt actually reached
 * storage but the phone never heard back, the retry gets an "already exists"
 * answer. That is only treated as success when the stored file is byte-for-byte
 * the same photo, so an unrelated file at the same path is never attached.
 */

export function isStorageDuplicateError(error: unknown): boolean {
  const e = error as { message?: unknown; error?: unknown; statusCode?: unknown; status?: unknown } | null;
  if (!e) return false;
  const msg = String(e?.message || e?.error || '').toLowerCase();
  const status = String(e?.statusCode ?? e?.status ?? '');
  return msg.includes('duplicate') || msg.includes('already exists') || status === '409';
}

/** Same extension rule uploadWithRetry uses, so we look up the name that was really stored. */
export function storedChecklistPhotoName(fileName: string, file: { type?: string }): string {
  const type = file.type || 'image/jpeg';
  if (type === 'image/heic' || type === 'image/heif') return fileName.replace(/\.[^./]+$/, '') + '.heic';
  return fileName;
}

/** New unique filename for a checklist photo: <user id>/<random>.jpg */
export function newChecklistPhotoFileName(userId: string | null | undefined): string {
  let id: string;
  try {
    id = globalThis.crypto?.randomUUID?.() ?? '';
  } catch {
    id = '';
  }
  if (!id) id = `${Date.now()}-${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
  return `${userId || 'unknown'}/${id}.jpg`;
}

async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const x = new Uint8Array(await a.arrayBuffer());
  const y = new Uint8Array(await b.arrayBuffer());
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/**
 * True only when the object already at objectName is exactly the photo we tried
 * to upload. Any error, missing file, or difference returns false.
 */
export async function storedChecklistPhotoMatches(
  supabase: { storage: { from: (bucket: string) => { download: (name: string) => Promise<{ data: Blob | null; error: unknown }> } } },
  bucket: string,
  objectName: string,
  file: Blob,
): Promise<boolean> {
  try {
    const { data, error } = await supabase.storage.from(bucket).download(objectName);
    if (error || !data) return false;
    return await sameBytes(data as Blob, file);
  } catch {
    return false;
  }
}

export interface ChecklistPhotoScope {
  userId: string | null;
  locationId: string | null;
  submissionId: string | null;
}

/**
 * A kept failed photo may only be retried by the same person, at the same store,
 * on the same submission. A submission that did not exist yet (null) may become
 * the one created for this run; any other change blocks the retry.
 */
export function sameChecklistPhotoScope(kept: ChecklistPhotoScope, now: ChecklistPhotoScope): boolean {
  if (!kept.userId || kept.userId !== now.userId) return false;
  if ((kept.locationId ?? null) !== (now.locationId ?? null)) return false;
  if (kept.submissionId && kept.submissionId !== now.submissionId) return false;
  return true;
}
