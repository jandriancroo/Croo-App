import { useEffect, useState } from 'react';
import { useLocation as useRouterLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { isPunchDeviceUser } from '@/lib/punchDevicePairing';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { TABLET_IDLE_MS, exitButtonBottom, visibleDockHeight } from '@/lib/tabletMode';
import {
  clearTabletSessionMarker,
  endTabletSession,
  getTabletSession,
  isTabletSessionExpired,
  isTabletSessionStarting,
  type EndReason,
} from '@/lib/tabletSession';

/**
 * Runs at the app root on every page. Does nothing unless an employee session was opened from a
 * paired punch clock tablet ("Open app"). While one is active:
 *   - 60 s with no interaction (pointer, touch, key, scroll, form / checklist input) -> logout
 *   - the session's server expiry passes -> logout
 *   - going to /punch-clock -> logout
 *   - a floating "Exit to punch clock" button in the bottom-right corner, above the bottom nav bar
 *     when there is one, free-floating on full-screen views
 * Every logout ends the session on the server first (see lib/tabletSession.ts).
 */
export function TabletSessionShell() {
  const { user, loading } = useAuth();
  const route = useRouterLocation();
  const queryClient = useQueryClient();
  const marker = getTabletSession();
  const active = !!marker && !!user && !isPunchDeviceUser(user) && user.id === marker.userId;

  const end = (reason: EndReason) => {
    void endTabletSession(reason, { clearQueryCache: () => queryClient.clear() });
  };

  // Stale or mismatched marker (tablet already back on its device session, or a different person).
  useEffect(() => {
    if (loading || !marker || isTabletSessionStarting()) return;
    if (!user) { end('signed_out'); return; }
    if (isPunchDeviceUser(user)) { clearTabletSessionMarker(); return; }
    if (user.id !== marker.userId) end('signed_out');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.id, marker?.id]);

  // Exit by navigating to the punch clock.
  useEffect(() => {
    if (active && route.pathname === '/punch-clock') end('exit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, route.pathname]);

  // Server expiry.
  useEffect(() => {
    if (!active || !marker) return;
    const tick = () => { const m = getTabletSession(); if (m && isTabletSessionExpired(m)) end('expired'); };
    tick();
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, marker?.id]);

  useIdleTimer({ enabled: active, timeoutMs: TABLET_IDLE_MS, onIdle: () => end('idle') });

  if (!active) return null;
  return <ExitToPunchClockButton onExit={() => end('exit')} />;
}

export function ExitToPunchClockButton({ onExit }: { onExit: () => void }) {
  const [dock, setDock] = useState(() => visibleDockHeight());
  useEffect(() => {
    const update = () => setDock(visibleDockHeight());
    update();
    const id = window.setInterval(update, 1000);
    window.addEventListener('resize', update);
    return () => { window.clearInterval(id); window.removeEventListener('resize', update); };
  }, []);
  return (
    <button
      type="button"
      data-testid="exit-to-punch-clock"
      onClick={onExit}
      style={{ bottom: exitButtonBottom(dock) }}
      className="fixed right-4 z-[60] flex items-center gap-2 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background shadow-lg active:scale-95"
    >
      <LogOut className="h-4 w-4" />
      Exit to punch clock
    </button>
  );
}

export default TabletSessionShell;
