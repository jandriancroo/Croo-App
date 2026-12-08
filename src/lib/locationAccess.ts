export interface ScopeLocation { id: string }
export interface LocationAssignment { location_id: string; show_on_schedule: boolean }

export function allInScopeChecked(checkedIds: readonly string[], scopeLocations: readonly ScopeLocation[]): boolean {
  return scopeLocations.length > 0 && scopeLocations.every(location => checkedIds.includes(location.id));
}

export function checkAllInScope(checkedIds: readonly string[], scopeLocations: readonly ScopeLocation[]): string[] {
  return [...new Set([...checkedIds, ...scopeLocations.map(location => location.id)])];
}

export function diffAssignments(before: readonly LocationAssignment[], after: readonly LocationAssignment[]) {
  const previous = new Map(before.map(row => [row.location_id, row]));
  const next = new Map(after.map(row => [row.location_id, row]));
  return {
    inserts: after.filter(row => !previous.has(row.location_id)),
    deletes: before.filter(row => !next.has(row.location_id)),
    updates: after.filter(row => previous.has(row.location_id) && previous.get(row.location_id)!.show_on_schedule !== row.show_on_schedule),
  };
}

export function mirrorFlagUpdate(canManage: boolean, loaded: boolean, next: boolean) {
  return canManage && loaded !== next ? { all_locations_enabled: next } : {};
}