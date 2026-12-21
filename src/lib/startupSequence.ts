// Login sequence, one thing at a time, only after the Dash has loaded and gone idle:
//   1. manager dash slides up (if requested: 4-hour slot or first-time peek)
//   2. ~5 s later the Spookified invite (or right away if there was no slide-up)
// Nothing opens while a dialog or the manager dash is open; it waits until they close.

const INVITE_DELAY_AFTER_SLIDE_UP_MS = 5000;
const IDLE_SETTLE_MS = 800;

let dashReady = false;
let dashIdle = false;
let slideUpRequested = false;
let slideUpAt: number | null = null;
let dockOpen = false;
let openDock: (() => void) | null = null;
const waiters = new Set<() => void>();

function anyDialogOpen() {
  return !!document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]');
}

function blocked() {
  return dockOpen || anyDialogOpen();
}

function pump() {
  if (!dashIdle) return;
  if (slideUpRequested && slideUpAt === null && openDock && !blocked()) {
    slideUpAt = performance.now();
    openDock();
  }
  waiters.forEach((w) => w());
}

// Re-check whenever dialogs open/close (Radix toggles data-state / pointer-events on body).
let observer: MutationObserver | null = null;
function watch() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => pump());
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
}

/** Dashboard calls this on mount. The sequence starts when the browser is idle afterwards. */
export function markDashReady() {
  if (dashReady) return;
  dashReady = true;
  const go = () => setTimeout(() => { dashIdle = true; watch(); pump(); }, IDLE_SETTLE_MS);
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(go, { timeout: 3000 }); else setTimeout(go, 300);
}

/** Layout registers how to slide the manager dash up (mobile + manager only). */
export function registerDashSlideUp(open: (() => void) | null) {
  openDock = open;
  pump();
}

/** Layout reports dash open/closed so nothing stacks on top of it. */
export function setDockOpenState(open: boolean) {
  dockOpen = open;
  pump();
}

/** Ask for the manager dash to slide up once the Dash is idle (replaces Theo's voice auto-open). */
export function requestDashSlideUp() {
  if (slideUpRequested && slideUpAt === null) return; // already queued
  slideUpRequested = true;
  slideUpAt = null;
  pump();
}

/** Calls `show` once it is the invite's turn. Returns a cancel function. */
export function whenInviteAllowed(show: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const check = () => {
    if (done || !dashIdle) return;
    const slideUpPending = slideUpRequested && slideUpAt === null && !!openDock;
    if (slideUpPending || blocked()) return;
    const wait = slideUpAt === null ? 0 : slideUpAt + INVITE_DELAY_AFTER_SLIDE_UP_MS - performance.now();
    if (wait > 0) {
      if (!timer) timer = setTimeout(() => { timer = null; check(); }, wait);
      return;
    }
    done = true;
    waiters.delete(check);
    show();
  };
  waiters.add(check);
  check();
  return () => { done = true; waiters.delete(check); if (timer) clearTimeout(timer); };
}

/**
 * Anything that legitimately holds a Radix body pointer lock: an open dialog / alert dialog / sheet /
 * drawer, or an open menu / select list. Only when none of these is open is a body
 * pointer-events:none a leftover (the "screen frozen, taps do nothing" bug).
 */
function anyModalLayerOpen() {
  return !!document.querySelector(
    '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="menu"][data-state="open"],[role="listbox"][data-state="open"]',
  );
}

export type StrayPointerTrigger = 'mutation' | 'route' | 'visible' | 'pageshow' | 'manual';

/**
 * Clear a leftover body pointer-events:none when nothing modal is open.
 * Returns true when it actually cleared one.
 */
export function clearStrayPointerLock(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  if (document.body.style.pointerEvents === 'none' && !anyModalLayerOpen()) {
    document.body.style.pointerEvents = '';
    return true;
  }
  return false;
}

/**
 * Safety net: if nothing modal is open, a leftover body pointer-events:none is cleared.
 * Checks after body style / child changes (a beat later, Radix sets the lock before its content
 * mounts), when the app comes back to the foreground, and on demand (route changes call
 * clearStrayPointerLockSoon). onCleared hears about every real clear (for logging).
 */
let guardCleared: ((trigger: StrayPointerTrigger) => void) | null = null;

export function installStrayPointerLockGuard(
  opts: { onCleared?: (trigger: StrayPointerTrigger) => void } = {},
): () => void {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return () => {};
  guardCleared = opts.onCleared ?? null;
  let timer = 0;
  const check = (trigger: StrayPointerTrigger) => {
    if (clearStrayPointerLock()) {
      try { opts.onCleared?.(trigger); } catch { /* never let logging break the guard */ }
    }
  };
  const mo = new MutationObserver(() => {
    if (!timer) timer = window.setTimeout(() => { timer = 0; check('mutation'); }, 300) as unknown as number;
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['style'], childList: true });
  const onVisible = () => {
    if (document.visibilityState === 'visible') window.setTimeout(() => check('visible'), 300);
  };
  const onPageShow = () => window.setTimeout(() => check('pageshow'), 300);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    mo.disconnect();
    if (timer) clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', onPageShow);
    if (guardCleared === opts.onCleared) guardCleared = null;
  };
}

/** Route changed: re-check a beat later (a dialog that unmounted mid-navigation can leave the lock). */
export function clearStrayPointerLockSoon(trigger: StrayPointerTrigger = 'route', delayMs = 300): () => void {
  const id = window.setTimeout(() => {
    if (clearStrayPointerLock()) {
      try { guardCleared?.(trigger); } catch { /* ignore */ }
    }
  }, delayMs);
  return () => clearTimeout(id);
}

/** Test-only reset. */
export function __resetStartupSequence() {
  dashReady = dashIdle = slideUpRequested = dockOpen = false;
  slideUpAt = null; openDock = null; waiters.clear();
  observer?.disconnect(); observer = null;
}
