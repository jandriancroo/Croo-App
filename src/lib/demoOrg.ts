/**
 * Demo organization detection and UI/action guards.
 *
 * A CrooHQ demo organization is identified either by an explicit `is_demo` flag
 * or by the `demo-` organization slug convention (e.g. `demo-playa-bowls-south-jersey`).
 * Real production organizations never match this check.
 */
export interface DemoOrgLike {
  is_demo?: boolean | null;
  slug?: string | null;
  organization_slug?: string | null;
}

export const DEMO_DISABLED_LABEL = "No demo";

export const DEMO_DISABLED_SETTINGS_SECTIONS = new Set([
  "inventory",
  "punch-clock",
]);

export const DEMO_DISABLED_INTEGRATIONS = new Set([
  "clover",
  "qubeyond",
  "adp",
]);

export function isDemoOrganization(input?: DemoOrgLike | null): boolean {
  if (!input) return false;
  if (input.is_demo === true) return true;
  const slug = (input.organization_slug ?? input.slug ?? "").trim().toLowerCase();
  return slug.startsWith("demo-");
}

export function isDemoDisabledSection(sectionId: string, isDemoOrg: boolean): boolean {
  return isDemoOrg && DEMO_DISABLED_SETTINGS_SECTIONS.has(sectionId);
}

export function isDemoDisabledIntegration(integrationKey: string, isDemoOrg: boolean): boolean {
  return isDemoOrg && DEMO_DISABLED_INTEGRATIONS.has(integrationKey.toLowerCase());
}
