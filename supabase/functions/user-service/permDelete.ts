// Permanent delete ("Former employee"). Pure orchestration so it can be tested with mocks.
// Never calls auth.admin.deleteUser: deleting the login cascades away clock-ins and pay history.
export const PD_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function statusForRpcError(code: string | undefined): number {
  if (code === 'PD403') return 403;
  if (code === 'PD409') return 409;
  return 500;
}

/** Object path inside the profile-photos bucket, or null when the URL is not one of ours. */
export function profilePhotoPath(url: string | null | undefined, supabaseUrl: string): string | null {
  if (!url) return null;
  const prefix = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/profile-photos/`;
  if (!url.startsWith(prefix)) return null;
  const path = decodeURIComponent(url.slice(prefix.length).split('?')[0]);
  if (!path || path.includes('..')) return null;
  return path;
}

export interface PermDeleteResult { status: number; body: Record<string, unknown> }

export async function runPermDelete(admin: any, callerId: string, rawBody: unknown, supabaseUrl: string): Promise<PermDeleteResult> {
  const userId = (rawBody as any)?.userId;
  if (typeof userId !== 'string' || !PD_UUID_RE.test(userId)) return { status: 400, body: { error: 'userId must be a UUID' } };

  const { data, error } = await admin.rpc('perm_delete_employee', { _caller: callerId, _target: userId });
  if (error) {
    const status = statusForRpcError(error.code);
    return { status, body: { error: status === 403 ? 'Not allowed' : status === 409 ? error.message : 'Delete failed' } };
  }
  const auditId: string = data.audit_id;

  // Lock the login (no email is sent: email_confirm true marks the new address confirmed).
  const ban = await admin.auth.admin.updateUserById(userId, {
    ban_duration: '876000h',
    email: `former-${userId}@deleted.invalid`,
    email_confirm: true,
    user_metadata: {},
  });
  if (ban.error) {
    const restore = await admin.rpc('perm_delete_employee_restore', { _audit_id: auditId });
    await admin.rpc('perm_delete_audit_finish', { _audit_id: auditId, _auth: { ok: false, error: ban.error.message, restored: !restore.error }, _storage: null, _warnings: null });
    return { status: 500, body: { error: 'Could not lock the login; nothing was deleted.' } };
  }

  const warnings: string[] = [];
  const removed: string[] = [];
  const path = profilePhotoPath(data.photo_url, supabaseUrl);
  if (path) {
    const { error: rmErr } = await admin.storage.from('profile-photos').remove([path]);
    if (rmErr) warnings.push('Profile photo could not be removed'); else removed.push(`profile-photos/${path}`);
  }
  await admin.rpc('perm_delete_audit_finish', { _audit_id: auditId, _auth: { ok: true }, _storage: removed, _warnings: warnings });
  return { status: 200, body: { success: true, message: 'Permanently deleted', warnings } };
}

/** Only an orphaned login (no profile, not a tablet) may be deleted, and only by a super admin. */
export async function runDeleteAuthUser(admin: any, callerId: string, rawBody: unknown): Promise<PermDeleteResult> {
  const userId = (rawBody as any)?.userId;
  if (typeof userId !== 'string' || !PD_UUID_RE.test(userId)) return { status: 400, body: { error: 'userId must be a UUID' } };
  const { data: isSuper } = await admin.rpc('is_super_admin', { _user_id: callerId });
  if (isSuper !== true) return { status: 403, body: { error: 'Not allowed' } };
  const { data: profile, error: profileErr } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (profileErr) return { status: 500, body: { error: 'Delete failed' } };
  if (profile) return { status: 403, body: { error: 'Use Permanently delete' } };
  const { data: device, error: deviceErr } = await admin.from('punch_clock_devices').select('id').eq('auth_user_id', userId).limit(1).maybeSingle();
  if (deviceErr) return { status: 500, body: { error: 'Delete failed' } };
  if (device) return { status: 403, body: { error: 'Not allowed' } };
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error && !String(error.message).includes('not found')) return { status: 500, body: { error: 'Delete failed' } };
  return { status: 200, body: { success: true } };
}
