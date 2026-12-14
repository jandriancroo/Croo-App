/**
 * Auto-restore paired-device kiosk mode.
 *
 * Runs at app root. On cold launch of a paired tablet, ensures the app
 * signs out any lingering human session, restores the device session, and
 * navigates to /punch-clock — so force-quitting and reopening always lands
 * on the punch clock, never on a login screen or a manager's dashboard.
 *
 * Suppressed while the sessionStorage exit flag is set (an admin has
 * explicitly exited kiosk mode to use the tablet for other work). That
 * flag lives only for the current tab, so a force-quit clears it.
 */
import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/integrations/supabase/client';
import {
  isPaired,
  isKioskExitActive,
  isPairingDead,
  enterKioskMode,
  getPairing,
  updateStoredSession,
  isPunchDeviceUser,
  ensureDeviceSecret,
  isPairingLockBusy,
} from '@/lib/punchDevicePairing';
import { getTabletSession } from '@/lib/tabletSession';

// Cold-boot restore must never strand the tablet on a login screen because the
// network happened to be down at launch. Retry with backoff, and immediately
// when the network or the app comes back.
const RETRY_BACKOFF_MS = [2000, 5000, 10000, 20000, 30000];
const RETRY_STEADY_MS = 60000;

export const KioskAutoRestore = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading } = useAuth();
  const inFlightRef = useRef(false);
  const retryLoopRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const lastTouchRef = useRef(0);

  // Track typing/taps so a retry never yanks a manager off the login form.
  useEffect(() => {
    const touch = () => { lastTouchRef.current = Date.now(); };
    const events: (keyof DocumentEventMap)[] = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((e) => document.addEventListener(e, touch, { passive: true }));
    return () => events.forEach((e) => document.removeEventListener(e, touch));
  }, []);

  useEffect(() => {
    if (loading) return;
    if (inFlightRef.current) return;
    if (!isPaired()) return;
    // Pairing is only dead when the server said the device row is gone or
    // revoked. A failed token restore is retryable (reissue handles it), so we
    // no longer bail out on a one-off failure.
    if (isPairingDead()) return;
    // Shared tablet mode: an employee opened the app from this punch clock. TabletSessionShell owns
    // that session (idle / Exit / expiry) and puts the device session back itself.
    if (getTabletSession()) return;


    const path = location.pathname;
    const isDeviceSession = isPunchDeviceUser(user);

    // Case A: user explicitly navigated to /punch-clock but isn't the device
    // session yet → sign out current user, restore device session. Ignore
    // the "just exited" flag here because tapping Punch Clock is an explicit
    // request to re-enter kiosk mode.
    const explicitPunchClock = path === '/punch-clock' && !isDeviceSession;

    // Case B: cold launch with NO signed-in user and no exit flag → restore
    // kiosk so force-quit + reopen always returns to the punch clock.
    const coldRestore =
      !isKioskExitActive() && !isDeviceSession && !user && path !== '/punch-clock';

    // Case C: device session is alive but the tablet opened on some other
    // route (e.g. HomeRoute redirected to /dashboard after power loss).
    // Just route to the PIN screen; the session is already correct.
    const deviceSessionElsewhere =
      !isKioskExitActive() && isDeviceSession && path !== '/punch-clock';

    // Case D: a lingering human session on a paired tablet should be
    // replaced by the device session anywhere outside the exit-kiosk flag.
    const humanSessionOnPairedTablet =
      !isKioskExitActive() && !!user && !isDeviceSession && path !== '/punch-clock';

    if (!explicitPunchClock && !coldRestore && !deviceSessionElsewhere && !humanSessionOnPairedTablet) return;
    if (!getPairing()) return;


    inFlightRef.current = true;
    (async () => {
      // Case C already has the right session; just navigate.
      if (deviceSessionElsewhere) {
        navigate('/punch-clock', { replace: true });
        inFlightRef.current = false;
        return;
      }

      const ok = await enterKioskMode('boot-restore');
      if (ok) {
        // Legacy tablet with a working session but no durable key → mint one
        // quietly. This is the migration path: no new pairing code needed.
        ensureDeviceSecret().catch(() => {});
        navigate('/punch-clock', { replace: true });
      } else if (!isPairingDead()) {
        startRetryLoop();
      }
      inFlightRef.current = false;
    })();

    // ---- retry machinery -------------------------------------------------

    function clearRetry() {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryLoopRef.current = false;
      retryAttemptRef.current = 0;
    }

    function stillEligible(): boolean {
      if (!isPaired()) return false;
      if (isPairingDead()) return false;
      if (isKioskExitActive()) return false;
      // Already restored and parked on the punch clock → nothing to do.
      if (window.location.pathname === '/punch-clock' && isPunchDeviceUser(user)) return false;
      return true;
    }

    async function attemptRestore() {
      if (!retryLoopRef.current) return;
      if (!stillEligible()) { clearRetry(); return; }
      // A manager may be typing on the login screen — don't interrupt.
      const typingOnAuth =
        window.location.pathname === '/auth' && Date.now() - lastTouchRef.current < 60 * 1000;

      if (!typingOnAuth && !inFlightRef.current) {
        inFlightRef.current = true;
        const restored = await enterKioskMode('boot-restore').catch(() => false);
        inFlightRef.current = false;
        if (restored) {
          ensureDeviceSecret().catch(() => {});
          clearRetry();
          navigate('/punch-clock', { replace: true });
          return;
        }
        if (isPairingDead()) { clearRetry(); return; }
      }
      scheduleNext();
    }

    function scheduleNext() {
      if (!retryLoopRef.current) return;
      const i = retryAttemptRef.current;
      const delay = RETRY_BACKOFF_MS[i] ?? RETRY_STEADY_MS;
      retryAttemptRef.current = i + 1;
      retryTimerRef.current = window.setTimeout(() => { attemptRestore(); }, delay);
    }

    function startRetryLoop() {
      if (retryLoopRef.current) return;   // only one loop at a time
      retryLoopRef.current = true;
      retryAttemptRef.current = 0;
      console.log('[KioskAutoRestore] Boot restore failed — retrying until the tablet reconnects.');
      scheduleNext();
    }

    const onBackOnline = () => {
      if (!retryLoopRef.current) return;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      attemptRestore();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') onBackOnline(); };

    window.addEventListener('online', onBackOnline);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.removeEventListener('online', onBackOnline);
      document.removeEventListener('visibilitychange', onVisible);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryLoopRef.current = false;
    };
  }, [loading, user?.id, location.pathname, navigate]);



  // Mirror rotated refresh tokens back into our own storage so a subsequent
  // cold launch can always restore the device session. Supabase rotates the
  // refresh token on every refresh; if we don't capture the new one, the
  // stored copy becomes stale and enterKioskMode() fails with "Could not
  // restore paired session."
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) return;
      if (event !== 'TOKEN_REFRESHED' && event !== 'SIGNED_IN') return;
      const isDeviceSession = isPunchDeviceUser(session.user);
      if (!isDeviceSession) return;
      if (!isPaired()) return;
      updateStoredSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
      });
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Daily self-heal: paired kiosk tablets that stay open for days accumulate
  // stale JS, stale query caches and stale auth state. Once per day, in the
  // pre-open window (4:00–5:59 AM local), reload the page so the tablet starts
  // every business day on fresh code and fresh data.
  //
  // Guards (never interrupt a human mid-punch):
  //   - only on paired devices
  //   - only while sitting on /punch-clock
  //   - only if no touch/click/keypress in the last 3 minutes
  // Purely a page reload — no punch clock logic, UI or access rules change.
  useEffect(() => {
    if (!isPaired()) return;

    const LAST_KEY = 'croohq_kiosk_daily_reload_v1';
    let lastInteraction = Date.now();
    const touch = () => { lastInteraction = Date.now(); };
    const events: (keyof DocumentEventMap)[] = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((e) => document.addEventListener(e, touch, { passive: true }));

    const tick = () => {
      const now = new Date();
      const hour = now.getHours();
      if (hour < 4 || hour >= 6) return;
      if (window.location.pathname !== '/punch-clock') return;
      if (Date.now() - lastInteraction < 3 * 60 * 1000) return;
      // Never reload while a pairing repair is in flight (shared lock).
      if (isPairingLockBusy()) return;


      const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      let last: string | null = null;
      try { last = localStorage.getItem(LAST_KEY); } catch {}
      if (last === today) return;
      try { localStorage.setItem(LAST_KEY, today); } catch {}

      console.log('[KioskAutoRestore] Daily pre-open refresh — reloading tablet.');
      window.location.reload();
    };

    const id = window.setInterval(tick, 60 * 1000);
    tick();
    return () => {
      window.clearInterval(id);
      events.forEach((e) => document.removeEventListener(e, touch));
    };
  }, []);

  return null;
};

