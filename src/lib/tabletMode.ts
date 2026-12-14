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
