/**
 * True inside the native iPhone app (Capacitor shell). Same check main.tsx uses: there the web
 * bundle ships inside the app, so a page reload can never load a newer build (and can leave the
 * webview blank).
 */
export function isNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      ((window as any).Capacitor?.isNativePlatform?.() ?? false) ||
      !/^https?:$/.test(window.location.protocol)
    );
  } catch {
    return false;
  }
}
