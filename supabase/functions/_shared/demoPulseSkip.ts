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
