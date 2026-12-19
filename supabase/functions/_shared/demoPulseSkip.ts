// Demo organizations (prospect demos, e.g. `demo-playa-bowls-south-jersey`) must
// not receive Daily Pulse or Weekly Pulse emails. Jordan, Dec 19 2026.
// A demo org is identified by the `demo-` organization slug convention, the same
// rule the app uses in src/lib/demoOrg.ts. `is_test_location` is NOT used because
// non-demo test stores (Misty Ln, Lite QA) also carry it.
// Fail-open: if the lookup fails, the email is sent as before so real stores
// never lose their Pulse because of this check.
// deno-lint-ignore no-explicit-any
export function isDemoOrgSlug(slug: unknown): boolean {
  return typeof slug === "string" && slug.trim().toLowerCase().startsWith("demo-");
}

// deno-lint-ignore no-explicit-any
export async function isDemoPulseLocation(supabase: any, locationId: string | null | undefined): Promise<boolean> {
  if (!locationId) return false;
  try {
    const { data: loc, error } = await supabase
      .from("locations")
      .select("organization_id")
      .eq("id", locationId)
      .maybeSingle();
    if (error || !loc?.organization_id) return false;
    const { data: org, error: orgErr } = await supabase
      .from("organizations")
      .select("slug")
      .eq("id", loc.organization_id)
      .maybeSingle();
    if (orgErr || !org) return false;
    return isDemoOrgSlug(org.slug);
  } catch {
    return false;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Location a push notification belongs to, for the demo-org check only.
 * Prefers the location the handler resolved (top-level `location_id`, or derived
 * from chat / post / schedule / applicant thread), then falls back to the raw
 * payload: `locationId`, `data.location_id`, `data.locationId`. Older feed-post
 * and feed-comment DB triggers send the store only inside `data.location_id`.
 * Returns null when no valid UUID is found (the check then does nothing).
 */
export function pushDemoCheckLocationId(
  resolvedLocationId: unknown,
  input: { location_id?: unknown; locationId?: unknown; data?: unknown } | null | undefined,
): string | null {
  const data = input?.data && typeof input.data === "object" && !Array.isArray(input.data)
    ? input.data as Record<string, unknown>
    : {};
  for (const value of [resolvedLocationId, input?.location_id, input?.locationId, data.location_id, data.locationId]) {
    if (typeof value === "string" && UUID_RE.test(value.trim())) return value.trim();
  }
  return null;
}
