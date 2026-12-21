/**
 * Shared tablet mode: smooth exit back to the punch clock.
 *
 * Ending a tablet session still hard-reloads to /punch-clock (so no employee state stays in memory).
 * A reload restarts the app, which used to show the hopping-logo splash for ~2 s. Instead:
 *   1. Before ending, a black cover fades in over the app (~250 ms).
 *   2. A sessionStorage flag is written right before the reload.
 *   3. On the next page, index.html paints black before anything else, and the splash is skipped.
 *      A black cover stays up until the PIN pad has painted, then fades away.
 * Nothing here touches the server revoke, sign-out, storage cleanup or punch logic.
 */
export const PUNCH_EXIT_FADE_KEY = 'croohq_punch_exit_fade_v1';
export const PUNCH_EXIT_FADE_MS = 250;
const COVER_ID = 'croohq-punch-exit-cover';
const MAX_HOLD_MS = 6000;

export function prefersReducedMotion(): boolean {
  try {
    return !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function makeCover(opacity: string): HTMLDivElement {
  const el = document.createElement('div');
  el.id = COVER_ID;
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;background:#000;pointer-events:auto;opacity:' + opacity + ';';
  document.body.appendChild(el);
  return el;
}

function getCover(): HTMLElement | null {
  return typeof document !== 'undefined' ? document.getElementById(COVER_ID) : null;
}

/** Fade the screen to black. Resolves when the fade is done (immediately with reduced motion). */
export function fadeOutToBlack(): Promise<void> {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve();
  if (getCover()) return Promise.resolve();
  const reduced = prefersReducedMotion();
  const el = makeCover(reduced ? '1' : '0');
  if (reduced) return Promise.resolve();
  el.style.transition = `opacity ${PUNCH_EXIT_FADE_MS}ms ease-in`;
  // Force a style read so the transition starts from 0.
  void el.offsetHeight;
  el.style.opacity = '1';
  return new Promise((resolve) => window.setTimeout(resolve, PUNCH_EXIT_FADE_MS));
}

/** Remember across the reload that the next page should start black. Call after storage cleanup. */
export function markPunchExitFade() {
  try { sessionStorage.setItem(PUNCH_EXIT_FADE_KEY, String(Date.now())); } catch {}
}

export function isPunchExitFadePending(): boolean {
  try { return !!sessionStorage.getItem(PUNCH_EXIT_FADE_KEY); } catch { return false; }
}

function clearFlag() {
  try { sessionStorage.removeItem(PUNCH_EXIT_FADE_KEY); } catch {}
}

let armed = false;

/**
 * Call once at app start. If we arrived from a tablet-session exit, put up the black cover and
 * reveal the punch clock once it has painted. Returns true when a fade-in is pending.
 */
export function armPunchExitFadeIn(): boolean {
  if (armed || typeof document === 'undefined') return armed;
  if (!isPunchExitFadePending()) return false;
  armed = true;
  clearFlag();
  try { document.documentElement.style.backgroundColor = '#000'; } catch {}
  if (!getCover() && document.body) makeCover('1');
  // Safety: never leave the screen black if the punch clock does not report in.
  window.setTimeout(() => revealAfterPunchExitFade(), MAX_HOLD_MS);
  return true;
}

let revealed = false;

/** Called by the punch clock after it mounts. Fades the black cover away. */
export function revealAfterPunchExitFade() {
  if (!armed || revealed) return;
  revealed = true;
  const done = () => {
    try { getCover()?.remove(); } catch {}
    try { document.documentElement.style.backgroundColor = ''; } catch {}
    armed = false;
  };
  // Two frames so the PIN pad is actually painted underneath before we fade.
  const start = () => {
    const el = getCover();
    if (!el || prefersReducedMotion()) { done(); return; }
    el.style.transition = `opacity ${PUNCH_EXIT_FADE_MS}ms ease-out`;
    el.style.opacity = '0';
    window.setTimeout(done, PUNCH_EXIT_FADE_MS + 20);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(start));
  else start();
}
