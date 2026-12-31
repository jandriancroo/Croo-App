// Chats page location scoping: which stores the page reads, and the store tag on each item.
// Separate from the app's main location picker: it only changes what the Chats page shows.

export interface ChatStore {
  id: string;
  name: string;
  organization_id?: string | null;
}

/** The viewer's own stores in the organization they are switched into. */
export function chatStores<T extends ChatStore>(locations: T[], current: ChatStore | null | undefined): T[] {
  if (!current?.id) return [];
  const org = current.organization_id ?? locations.find((l) => l.id === current.id)?.organization_id ?? null;
  const mine = org ? locations.filter((l) => l.organization_id === org) : locations.filter((l) => l.id === current.id);
  return [...mine].sort((a, b) => a.name.localeCompare(b.name));
}

/** Tag for an item sent to these stores. Null when the viewer has only one store (nothing to tell apart). */
export function storeTag(ids: (string | null | undefined)[], stores: ChatStore[]): string | null {
  if (stores.length < 2) return null;
  const hit = stores.filter((s) => ids.includes(s.id));
  if (!hit.length) return null;
  if (hit.length === 1) return hit[0].name;
  return hit.length === stores.length ? 'All stores' : `${hit.length} stores`;
}

/** Names behind a multi-store tag, for the list shown when it is tapped. */
export function storeNames(ids: (string | null | undefined)[], stores: ChatStore[]): string[] {
  return stores.filter((s) => ids.includes(s.id)).map((s) => s.name);
}
