// THE client rules for sending one Team Feed post / announcement to several stores (Jordan, Dec 13 2026).
// The database enforces the same scope (0149 _announcement_target_allowed); these rules only decide what the
// composer offers, so a blocked choice never reaches the server in normal use.
//
//  - Scope, not title: only admin tier and up (admin / district admin, org admin, brand admin, super admin)
//    get the Locations picker. Managers and below post to their single current store, no picker.
//  - The picker lists only stores in the poster's own scope: their switcher stores (user_locations) that are
//    switched on and in the SAME organization as the current store. "Select all" = exactly that list.
//  - The current store is always ticked: it is the post's own (home) store, so its channel / audience
//    picks stay exactly as today. Extra stores are added on top.
//  - Dedupe is by post id (feed) and by person (notifications), never by store.

export interface ScopeLocation {
  id: string;
  name: string;
  organization_id?: string | null;
  is_active?: boolean | null;
}

export interface PosterRoles {
  isAdmin: boolean;
  isOrgAdmin?: boolean;
  isSuperAdmin?: boolean;
}

/** Admin tier and up may pick several stores (still capped to their scope). */
export function canPickAnnouncementLocations(roles: PosterRoles): boolean {
  return !!(roles.isAdmin || roles.isOrgAdmin || roles.isSuperAdmin);
}

/** The stores this poster may send to from the current store. Current store first. */
export function announcementScopeLocations(
  locations: ScopeLocation[],
  current: ScopeLocation | null | undefined,
  roles: PosterRoles,
): ScopeLocation[] {
  if (!current?.id) return [];
  if (!canPickAnnouncementLocations(roles)) return [current];
  const org = current.organization_id ?? locations.find(l => l.id === current.id)?.organization_id ?? null;
  if (!org) return [current];
  const seen = new Set<string>([current.id]);
  const others = locations
    .filter(l => {
      if (!l.id || seen.has(l.id) || l.is_active === false || l.organization_id !== org) return false;
      seen.add(l.id);
      return true;
    })
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  return [current, ...others];
}

export function defaultAnnouncementLocationIds(currentLocationId: string | null | undefined): string[] {
  return currentLocationId ? [currentLocationId] : [];
}

/** Keep only in-scope ids, in scope order, no repeats. */
export function capToScope(selected: string[], scope: ScopeLocation[]): string[] {
  const wanted = new Set(selected);
  return scope.filter(l => wanted.has(l.id)).map(l => l.id);
}

/** "Select all" = every store in the poster's own scope, nothing else. */
export function selectAllAnnouncementLocations(scope: ScopeLocation[]): string[] {
  return scope.map(l => l.id);
}

/** Tick / untick one store. Out-of-scope ids are ignored; the current (home) store can't be unticked. */
export function toggleAnnouncementLocation(
  selected: string[], id: string, scope: ScopeLocation[], currentLocationId: string,
): string[] {
  const withHome = (ids: string[]) => capToScope([currentLocationId, ...ids], scope);
  if (!scope.some(l => l.id === id) || id === currentLocationId) return withHome(selected);
  return selected.includes(id) ? withHome(selected.filter(x => x !== id)) : withHome([...selected, id]);
}

/** Untick everything but the current (home) store. */
export function clearAnnouncementLocations(currentLocationId: string): string[] {
  return [currentLocationId];
}

/** Feed dedupe: one card per post id, first occurrence wins (display only, not access control). */
export function dedupePostsById<T extends { id: string }>(posts: T[]): T[] {
  const seen = new Set<string>();
  return posts.filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true)));
}

/** Notification dedupe: one push per person, never the author. */
export function dedupeRecipientIds(ids: (string | null | undefined)[], authorId: string): string[] {
  return Array.from(new Set(ids.filter((id): id is string => !!id && id !== authorId)));
}
