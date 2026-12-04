/**
 * Tiny browser-side copy of slow-to-compute screens (inventory count cards,
 * items list) so they can show instantly while fresh numbers load in the
 * background. Keyed by user + location so a shared store tablet never shows
 * one person's numbers to another. Every failure is swallowed: this is only a
 * head start, never the source of truth.
 */
const PREFIX = "croo:qc:v1:";
const MAX_CHARS = 1_500_000;

export interface PersistedEntry<T> {
  data: T;
  savedAt: number;
}

export function readPersisted<T>(key: string | null): PersistedEntry<T> | undefined {
  if (!key) return undefined;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== "number" || parsed.data === undefined) return undefined;
    return parsed as PersistedEntry<T>;
  } catch {
    return undefined;
  }
}

export function writePersisted<T>(key: string | null, data: T): void {
  if (!key) return;
  try {
    const raw = JSON.stringify({ data, savedAt: Date.now() });
    if (raw.length > MAX_CHARS) return;
    window.localStorage.setItem(PREFIX + key, raw);
  } catch {
    // Storage full or blocked (private mode): just skip the head start.
  }
}

/** Remove every saved copy, e.g. on sign-out. */
export function clearPersisted(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
