// Pure request checks for delete-time-punches (no Deno / network imports, so vitest can test it).
// Rule: the WHOLE batch is checked before anything is deleted. Any bad, missing or out-of-reach id
// rejects the whole batch and deletes nothing.

export const MAX_PUNCH_IDS = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export interface DeletePunchesDeps {
  /** Caller is manager-or-higher (has_role_or_higher 'manager'). */
  isManager: () => Promise<boolean>;
  /** Caller has_location_access to this store. */
  hasLocationAccess: (locationId: string) => Promise<boolean>;
  /** Each punch's OWN location_id, read with the service client. */
  lookupPunches: (ids: string[]) => Promise<{ id: string; location_id: string | null }[]>;
  /** Delete exactly these ids (only called after every check passed). Returns how many rows went. */
  deletePunches: (ids: string[], locationIds: string[]) => Promise<number | void>;
}

export interface DeletePunchesResult {
  status: number;
  body: Record<string, unknown>;
}

export async function runDeletePunches(body: any, deps: DeletePunchesDeps): Promise<DeletePunchesResult> {
  const raw = body?.punch_ids;
  const claimedLocation = body?.location_id;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { status: 400, body: { error: "punch_ids is required" } };
  }
  if (raw.length > MAX_PUNCH_IDS) {
    return { status: 400, body: { error: `Too many punches (max ${MAX_PUNCH_IDS})` } };
  }
  if (!raw.every(isUuid)) {
    return { status: 400, body: { error: "Every punch id must be a valid id" } };
  }
  if (claimedLocation != null && !isUuid(claimedLocation)) {
    return { status: 400, body: { error: "location_id must be a valid id" } };
  }
  const ids = [...new Set((raw as string[]).map((s) => s.toLowerCase()))];

  if (!(await deps.isManager())) return { status: 403, body: { error: "Forbidden" } };

  // Never trust the location in the request: look up where every punch really is.
  const found = await deps.lookupPunches(ids);
  const byId = new Map(found.map((p) => [String(p.id).toLowerCase(), p]));
  if (ids.some((id) => !byId.has(id))) {
    return { status: 404, body: { error: "Some punches were not found. Nothing was deleted." } };
  }
  const locations = [...new Set(ids.map((id) => byId.get(id)!.location_id))];
  if (locations.some((l) => !l)) return { status: 403, body: { error: "Forbidden" } };
  if (claimedLocation != null && locations.some((l) => l !== claimedLocation)) {
    return { status: 403, body: { error: "Forbidden" } };
  }
  for (const loc of locations as string[]) {
    if (!(await deps.hasLocationAccess(loc))) return { status: 403, body: { error: "Forbidden" } };
  }

  const n = await deps.deletePunches(ids, locations as string[]);
  return { status: 200, body: { success: true, deleted: typeof n === "number" ? n : ids.length, deleted_ids: ids } };
}

/**
 * Arguments for public.delete_time_punches_as (migration 0141). The database function stamps
 * _actor_id (the signed-in manager who asked) on every punch-history row the delete writes.
 */
export function deletePunchesRpcArgs(actorId: string, ids: string[], locationIds: string[]) {
  if (!isUuid(actorId)) throw new Error("actor id must be a valid id");
  return { _actor_id: actorId, _location_ids: locationIds, _punch_ids: ids };
}
