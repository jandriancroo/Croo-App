/**
 * Shared tablet mode — small pure rules shared by the settings switch, the punch clock button and the
 * tablet session shell. No network, no storage.
 */

export const TABLET_MODE_TITLE = 'Tablet mode';
export const TABLET_MODE_DESCRIPTION = 'Let clocked-in employees open the app from the punch clock without a separate login';

/** Idle logout after this long with no pointer / touch / key / scroll / input. */
export const TABLET_IDLE_MS = 60_000;

export type TabletModeToggleView = {
  disabled: boolean;
  /** Small line under the switch, or null. */
  note: string | null;
};

/** How the settings switch looks. The server enforces the same admin rule on save. */
export function tabletModeToggleView(s: {
  loading: boolean;
  available: boolean;
  canManage: boolean;
  saving: boolean;
}): TabletModeToggleView {
  if (s.loading) return { disabled: true, note: null };
  if (!s.available) return { disabled: true, note: 'Not available yet on this store.' };
  if (!s.canManage) return { disabled: true, note: 'Only org admins can change this.' };
  return { disabled: s.saving, note: null };
}

/**
 * The punch clock "Open app" button shows ONLY when the store has Tablet mode on and the person on
 * the punch screen is clocked in (not on break, not clocked out). Off = exactly today's screen.
 */
export function shouldShowOpenApp(s: {
  tabletModeEnabled: boolean;
  isClockedIn: boolean;
  isOnBreak: boolean;
  hasCode: boolean;
}): boolean {
  return s.tabletModeEnabled === true && s.isClockedIn === true && s.isOnBreak !== true && s.hasCode === true;
}

/** Gap between the floating Exit button and whatever is under it. */
export const EXIT_BUTTON_GAP_PX = 12;

/**
 * Bottom offset (CSS) for the floating "Exit to punch clock" button: just above the bottom nav bar
 * when one is showing (dockHeightPx > 0), otherwise free-floating above the safe area.
 */
export function exitButtonBottom(dockHeightPx: number | null | undefined): string {
  if (typeof dockHeightPx === 'number' && Number.isFinite(dockHeightPx) && dockHeightPx > 0) {
    return `${Math.round(dockHeightPx) + EXIT_BUTTON_GAP_PX}px`;
  }
  return 'calc(env(safe-area-inset-bottom, 0px) + 16px)';
}

/** Height of the visible bottom nav bar (Layout's .mobile-dock-container), or 0 when there is none. */
export function visibleDockHeight(doc: Document = document): number {
  const el = doc.querySelector('.mobile-dock-container') as HTMLElement | null;
  if (!el || el.classList.contains('hidden')) return 0;
  try {
    if (getComputedStyle(el).display === 'none') return 0;
  } catch {}
  const h = el.getBoundingClientRect().height;
  return Number.isFinite(h) && h > 0 ? h : 0;
}
