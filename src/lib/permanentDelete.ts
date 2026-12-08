/** Who may see "Permanently delete" in the profile dialog. The server re-checks everything. */
export interface PermDeleteViewer { id: string | null | undefined; role: string | null | undefined }
export interface PermDeleteTarget { id: string; is_active: boolean; role?: string | null; deleted_at?: string | null }

export function canPermanentlyDelete(viewer: PermDeleteViewer, target: PermDeleteTarget | null | undefined): boolean {
  if (!target || !viewer.id) return false;
  if (viewer.role !== 'super_admin' && viewer.role !== 'org_admin') return false;
  if (target.is_active !== false || target.deleted_at) return false;
  if (target.id === viewer.id) return false;
  if (target.role === 'super_admin' || target.role === 'org_admin') return false;
  return true;
}
