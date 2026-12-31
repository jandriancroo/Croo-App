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

/**
 * Stores a new chat belongs to: the fewest of my stores that cover everyone picked, the current
 * store first. A one-to-one chat keeps every store we share, so losing one of them doesn't hide it.
 */
export function chatStoresFor(memberStores: string[][], myStoreIds: string[], currentId: string, isGroup: boolean): string[] {
  const mine = [currentId, ...myStoreIds.filter((id) => id !== currentId)];
  const people = memberStores.map((ids) => ids.filter((id) => mine.includes(id))).filter((ids) => ids.length);
  if (!people.length) return [currentId];
  if (!isGroup) return mine.filter((id) => people[0].includes(id));
  const out: string[] = [];
  let left = people;
  while (left.length) {
    let best = mine[0];
    for (const id of mine) if (left.filter((p) => p.includes(id)).length > left.filter((p) => p.includes(best)).length) best = id;
    out.push(best);
    left = left.filter((p) => !p.includes(best));
  }
  return out;
}
