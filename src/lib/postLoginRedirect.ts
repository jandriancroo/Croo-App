import { isSafeInAppPath } from '@/lib/pushRouting';

// Email links opened while logged out: remember the linked page, then return
// there after sign-in instead of the dashboard. Only same-app paths are kept.
const KEY = 'croo.postLoginRedirect';

export function rememberPostLoginRedirect(path: string): void {
  try {
    if (!isSafeInAppPath(path) || path === '/' || path.startsWith('/auth')) return;
    sessionStorage.setItem(KEY, path);
  } catch { /* storage unavailable: fall back to dashboard */ }
}

let taken: string | null | undefined;

/**
 * Returns the saved path, or null. The saved copy is removed on first call, but
 * the answer is kept for this page load because sign-in navigates more than once
 * (user effect, splash, welcome animation); every one lands on the linked page.
 */
export function takePostLoginRedirect(): string | null {
  if (taken !== undefined) return taken;
  taken = null;
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!path || !isSafeInAppPath(path) || path === '/' || path.startsWith('/auth')) return null;
    taken = path;
    return path;
  } catch {
    return null;
  }
}
