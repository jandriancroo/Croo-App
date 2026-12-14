import { useEffect, useRef } from 'react';

/** Everything that counts as "someone is using it": pointer, touch, keys, scroll, and form / checklist input. */
export const IDLE_RESET_EVENTS = [
  'pointerdown', 'pointermove', 'touchstart', 'touchmove', 'mousedown', 'keydown', 'wheel', 'scroll', 'input', 'change', 'focusin',
] as const;

/**
 * Calls onIdle once after timeoutMs with no interaction. Any IDLE_RESET_EVENTS anywhere in the page
 * (capture phase, so inputs inside checklists / dialogs count too) restarts the countdown.
 */
export function useIdleTimer({ enabled, timeoutMs, onIdle }: { enabled: boolean; timeoutMs: number; onIdle: () => void }) {
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;

  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;
    let fired = false;
    const arm = () => {
      if (fired) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        fired = true;
        onIdleRef.current();
      }, timeoutMs);
    };
    arm();
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    for (const e of IDLE_RESET_EVENTS) document.addEventListener(e, arm, opts);
    window.addEventListener('scroll', arm, opts);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      for (const e of IDLE_RESET_EVENTS) document.removeEventListener(e, arm, opts);
      window.removeEventListener('scroll', arm, opts);
    };
  }, [enabled, timeoutMs]);
}
