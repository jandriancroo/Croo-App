import { useEffect } from 'react';
import { useLocation as useRouterLocation } from 'react-router-dom';
import {
  clearStrayPointerLockSoon,
  installStrayPointerLockGuard,
  type StrayPointerTrigger,
} from '@/lib/startupSequence';

/** Optional listener (freeze logging hooks in here). */
let onCleared: ((trigger: StrayPointerTrigger) => void) | null = null;
export function setTapSafetyNetListener(fn: ((trigger: StrayPointerTrigger) => void) | null) {
  onCleared = fn;
}

/**
 * App-wide tap safety net (every route, including pages without Layout).
 * If <body> is left with pointer-events:none while nothing modal is open (a Radix dialog / sheet /
 * menu that closed or unmounted badly), every tap is dead. This clears it after body changes, on
 * route change, and when the app comes back to the foreground. Renders nothing.
 */
export function TapSafetyNet() {
  const route = useRouterLocation();
  useEffect(() => installStrayPointerLockGuard({ onCleared: (t) => onCleared?.(t) }), []);
  useEffect(() => clearStrayPointerLockSoon('route'), [route.pathname]);
  return null;
}

export default TapSafetyNet;
