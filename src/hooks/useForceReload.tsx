import { useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';
import { subscribeUniversalUpdate } from '@/lib/universalUpdate';
import { performDeferrableReload } from '@/utils/deferrableReload';
import { fetchServerVersion } from '@/utils/buildVersion';
import { isNativeShell } from '@/utils/nativeShell';

declare const __APP_VERSION__: string;

// Get current app version from build
export function getCurrentAppVersion(): string {
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown';
}

const RELOAD_ATTEMPT_KEY = 'croohq_outdated_reload_for_v1';

/**
 * Should this device reload to pick up a newer published build?
 * Decided ONLY from the live /version.json (what croohq.com is actually serving), never from
 * versions other users report on their profiles: a preview or native build there can be "newer"
 * than anything published, a reload can never reach it, so it reloaded again and again.
 * One reload per published version: if we already reloaded for that version and are still behind
 * (stale cache), don't try again.
 */
export function shouldReloadForVersion(
  current: string,
  serverVersion: string | null,
  lastAttemptFor: string | null,
): boolean {
  if (!serverVersion || !current || current === 'unknown') return false;
  if (current.localeCompare(serverVersion, undefined, { numeric: true }) >= 0) return false;
  if (lastAttemptFor === serverVersion) return false;
  return true;
}

function readAttempt(): string | null {
  try { return sessionStorage.getItem(RELOAD_ATTEMPT_KEY); } catch { return null; }
}
function writeAttempt(v: string) {
  try { sessionStorage.setItem(RELOAD_ATTEMPT_KEY, v); } catch { /* ignore */ }
}

export function useForceReload() {
  const { user } = useAuth();
  const hasReportedVersion = useRef(false);
  const lastCheckTime = useRef(0);

  const checkForUpdates = useCallback(async () => {
    // Throttle checks to once per 60 seconds
    const now = Date.now();
    if (now - lastCheckTime.current < 60000) return;
    lastCheckTime.current = now;

    const currentVersion = getCurrentAppVersion();
    if (currentVersion === 'unknown') return;

    // Native app: the bundle ships inside the app; a reload can't load a newer build.
    if (isNativeShell()) return;

    const serverVersion = await fetchServerVersion();
    if (!shouldReloadForVersion(currentVersion, serverVersion, readAttempt())) return;

    console.log(`[ForceReload] Outdated version detected (${currentVersion} < ${serverVersion}), reloading...`);
    writeAttempt(serverVersion as string);
    performDeferrableReload(() => window.location.reload(), 'outdated_version');
  }, []);

  // Universal update: one public channel every client listens on, signed in or
  // not, so a single button can refresh the whole company.
  useEffect(() => {
    // Punch-clock tablets handle the same signal themselves so a reload can
    // never land mid-punch.
    if (window.location.pathname.startsWith('/punch-clock')) return;
    // Native app: a reload re-opens the same bundled build (and can blank the webview).
    if (isNativeShell()) return;
    return subscribeUniversalUpdate(() => {
      console.log('[ForceReload] Universal update received, reloading...');
      performDeferrableReload(() => window.location.reload(), 'universal_update');
    });
  }, []);

  useEffect(() => {
    if (!user) return;

    // Subscribe to personal channel for force-reload signals
    const channel = supabase
      .channel(`user-updates:${user.id}`)
      .on('broadcast', { event: 'force-reload' }, () => {
        if (isNativeShell()) return;
        console.log('[ForceReload] Received reload signal, refreshing...');
        performDeferrableReload(() => window.location.reload(), 'personal_force_reload');
      })
      .subscribe();

    // Report version ONCE per session using sessionStorage
    const sessionKey = `version_reported_${user.id}`;
    if (!hasReportedVersion.current && !sessionStorage.getItem(sessionKey)) {
      hasReportedVersion.current = true;
      sessionStorage.setItem(sessionKey, 'true');
      
      const version = getCurrentAppVersion();
      (async () => {
        try {
          await supabase
            .from('profiles')
            .update({ app_version: version })
            .eq('id', user.id);
          console.log('[ForceReload] Reported app version:', version);
        } catch (err) {
          console.error('[ForceReload] Error reporting version:', err);
        }
      })();
    }

    // Check for updates on visibility change (after 2 min absence, not 30s)
    let lastActiveTime = Date.now();
    
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastActiveTime = Date.now();
      } else if (document.visibilityState === 'visible') {
        const timeSinceActive = Date.now() - lastActiveTime;
        // Only check after 2 minutes of absence (was 30 seconds)
        if (timeSinceActive > 120000) {
          console.log('[ForceReload] Tab became visible after extended absence, checking for updates...');
          checkForUpdates();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, checkForUpdates]);
}

// Function to trigger force reload for a specific user
export async function triggerForceReload(userId: string) {
  const channel = supabase.channel(`user-updates:${userId}`);
  await channel.send({
    type: 'broadcast',
    event: 'force-reload',
    payload: {}
  });
  await supabase.removeChannel(channel);
}
