export const PIN_DAYS = 14;

/** A pin lasts 14 days from when it was set. Pinning again starts a new 14 days. */
export function pinStillActive(pinned: boolean, pinnedAt: string | null | undefined, createdAt: string, now = Date.now()) {
  return pinned && now - new Date(pinnedAt ?? createdAt).getTime() < PIN_DAYS * 86_400_000;
}
