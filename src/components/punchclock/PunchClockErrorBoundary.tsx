// Crash guard around the /punch-clock route (Ryan, Dec 25 2026).
// React error #300 ("Rendered fewer hooks than expected") and any other render crash used to
// unmount the whole app and leave a paired tablet on a blank screen. This boundary:
//   1. logs the crash to client_debug_logs (tag punch_clock_render_crash) WITH errorInfo.componentStack,
//      which names the exact component that tripped;
//   2. saves that log on the device first, and sends it now or after the reload once a signed-in
//      session exists (the table only accepts inserts from signed-in users);
//   3. reloads the page once per 30-second cooldown so a one-off crash recovers by itself,
//      while a crash that repeats cannot loop;
//   4. always shows a dark, readable screen (never a blank white one) with a big Reload button.
// It does not change punch recording, PIN lookup or pairing.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { scrubText } from "@/utils/clientErrorLog";
import { LOADED_VERSION } from "@/utils/buildVersion";
import { isNativeShell } from "@/utils/nativeShell";
import { getPairing } from "@/lib/punchDevicePairing";

export const PUNCH_CLOCK_CRASH_TAG = "punch_clock_render_crash";
export const RELOAD_TS_KEY = "croo_punch_clock_crash_reload_ts";
export const PENDING_LOG_KEY = "croo_punch_clock_crash_pending_v1";
export const RELOAD_COOLDOWN_MS = 30_000;
const MAX_PENDING = 5;
const AUTO_RELOAD_DELAY_MS = 1200;

interface CrashRow {
  tag: string;
  user_id: string | null;
  location_id: string | null;
  payload: Record<string, unknown>;
  user_agent: string | null;
}

function shellKind(): "native" | "pwa" | "browser" {
  if (isNativeShell()) return "native";
  try {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches || (navigator as any).standalone === true;
    return standalone ? "pwa" : "browser";
  } catch {
    return "browser";
  }
}

/** Store id from the saved pairing, else the last selected store. Null when neither exists. */
export function readPunchClockLocationId(): string | null {
  try {
    const id = getPairing()?.location?.id;
    if (id) return id;
  } catch { /* ignore */ }
  try {
    return localStorage.getItem("currentLocationId") || null;
  } catch {
    return null;
  }
}

function readPending(): CrashRow[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_LOG_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePending(rows: CrashRow[]) {
  try {
    if (rows.length === 0) localStorage.removeItem(PENDING_LOG_KEY);
    else localStorage.setItem(PENDING_LOG_KEY, JSON.stringify(rows.slice(-MAX_PENDING)));
  } catch { /* ignore */ }
}

/** Save a crash row on the device before anything else (a reload can cancel a request in flight). */
function queueCrashRow(row: CrashRow) {
  writePending([...readPending(), row]);
}

let flushing = false;
/** Send saved crash rows if a signed-in session exists. Never throws. */
export async function flushPendingPunchClockCrashLogs(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const pending = readPending();
    if (pending.length === 0) return 0;
    const { data } = await supabase.auth.getSession();
    const uid = data?.session?.user?.id;
    if (!uid) return 0; // anonymous / session not restored yet: keep for later
    const remaining: CrashRow[] = [];
    for (const row of pending) {
      try {
        const { error } = await supabase.from("client_debug_logs").insert({ ...row, user_id: row.user_id ?? uid, payload: row.payload as Json });
        if (error) remaining.push(row);
        else sent++;
      } catch {
        remaining.push(row);
      }
    }
    // Keep rows added while we were sending.
    const added = readPending().slice(pending.length);
    writePending([...remaining, ...added]);
  } catch {
    /* never throw */
  } finally {
    flushing = false;
  }
  return sent;
}

export function buildCrashRow(error: unknown, info: Partial<ErrorInfo> | undefined, autoReload: boolean): CrashRow {
  const err = error as { message?: unknown; stack?: unknown; name?: unknown } | null;
  const message = scrubText(err?.message ?? String(error));
  const reactCode = /(?:Minified React error #|react\.dev\/errors\/)(\d+)/.exec(message)?.[1] ?? null;
  return {
    tag: PUNCH_CLOCK_CRASH_TAG,
    user_id: null,
    location_id: readPunchClockLocationId(),
    payload: {
      message,
      name: err?.name ? String(err.name).slice(0, 80) : null,
      react_error_code: reactCode,
      stack: err?.stack ? scrubText(err.stack) : null,
      componentStack: info?.componentStack ? scrubText(info.componentStack, 4000) : null,
      route: typeof window !== "undefined" ? scrubText(window.location.pathname, 300) : "",
      build: LOADED_VERSION,
      shell: shellKind(),
      auto_reload: autoReload,
      crashed_at: new Date().toISOString(),
    },
    user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
  };
}

/**
 * True when no auto-reload happened in the last cooldown window; records this reload's time.
 * If sessionStorage cannot be written, returns false (no auto-reload) so a crash can never loop.
 */
export function claimAutoReload(now = Date.now()): boolean {
  try {
    const prev = Number(sessionStorage.getItem(RELOAD_TS_KEY) || "0") || 0;
    if (prev && now - prev < RELOAD_COOLDOWN_MS && now >= prev) return false;
    sessionStorage.setItem(RELOAD_TS_KEY, String(now));
    return sessionStorage.getItem(RELOAD_TS_KEY) === String(now);
  } catch {
    return false;
  }
}

/** Page reload, kept behind an object so tests can replace it. */
export const punchClockReload = {
  run() {
    try {
      window.location.reload();
    } catch { /* ignore */ }
  },
};

interface Props {
  children: ReactNode;
}
interface State {
  failed: boolean;
  autoReloading: boolean;
}

export class PunchClockErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, autoReloading: false };
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidMount() {
    // After an auto-reload (or a later visit) send any crash saved before the reload.
    void flushPendingPunchClockCrashLogs();
    // A paired tablet may still be restoring its session right after launch; try once more.
    this.flushTimer = setTimeout(() => void flushPendingPunchClockCrashLogs(), 8000);
  }

  componentWillUnmount() {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    if (this.flushTimer) clearTimeout(this.flushTimer);
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const autoReload = claimAutoReload();
    try {
      console.error("[punch clock] render crash", error, info?.componentStack);
    } catch { /* ignore */ }
    try {
      queueCrashRow(buildCrashRow(error, info, autoReload));
    } catch { /* ignore */ }
    void flushPendingPunchClockCrashLogs();
    if (autoReload) {
      this.setState({ autoReloading: true });
      // Short pause so the log request can leave before the page unloads.
      this.reloadTimer = setTimeout(() => punchClockReload.run(), AUTO_RELOAD_DELAY_MS);
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { autoReloading } = this.state;
    return (
      <div
        data-punch-clock-crash-guard
        role="alert"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 2147483000,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 20,
          padding: 24,
          textAlign: "center",
          background: "#0a0a0a",
          color: "#ffffff",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 700 }}>Punch clock hit a snag</div>
        {autoReloading ? (
          <div style={{ fontSize: 20, color: "#e5e5e5" }}>Reloading punch clock…</div>
        ) : (
          <div style={{ fontSize: 18, color: "#e5e5e5" }}>Tap the button to reload the punch clock.</div>
        )}
        <button
          type="button"
          onClick={() => punchClockReload.run()}
          style={{
            minHeight: 64,
            minWidth: 260,
            padding: "16px 32px",
            fontSize: 22,
            fontWeight: 700,
            borderRadius: 16,
            border: "none",
            background: "#ffffff",
            color: "#0a0a0a",
            cursor: "pointer",
          }}
        >
          Reload punch clock
        </button>
        <div style={{ fontSize: 12, color: "#a3a3a3" }}>Build {LOADED_VERSION}</div>
      </div>
    );
  }
}

export default PunchClockErrorBoundary;
