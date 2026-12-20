import { describe, it, expect } from "vitest";
import {
  isDemoOrganization,
  isDemoDisabledSection,
  isDemoDisabledIntegration,
  DEMO_DISABLED_LABEL,
} from "./demoOrg";

describe("demoOrg guards", () => {
  it("identifies demo orgs by explicit is_demo flag or demo- slug", () => {
    expect(isDemoOrganization({ is_demo: true })).toBe(true);
    expect(isDemoOrganization({ slug: "demo-playa-bowls-south-jersey" })).toBe(true);
    expect(isDemoOrganization({ organization_slug: "demo-playa-bowls-san-antonio" })).toBe(true);
    expect(isDemoOrganization({ organization_slug: "DEMO-Upper" })).toBe(true);
  });

  it("never flags production organizations", () => {
    expect(isDemoOrganization(null)).toBe(false);
    expect(isDemoOrganization(undefined)).toBe(false);
    expect(isDemoOrganization({ slug: "jo-pizza-llc", is_demo: false })).toBe(false);
    expect(isDemoOrganization({ organization_slug: "ddm-pizza" })).toBe(false);
    expect(isDemoOrganization({ organization_slug: "my-demo-shop" })).toBe(false);
  });

  it("disables inventory and punch-clock settings cards only on demo orgs", () => {
    expect(DEMO_DISABLED_LABEL).toBe("No demo");
    expect(isDemoDisabledSection("inventory", true)).toBe(true);
    expect(isDemoDisabledSection("punch-clock", true)).toBe(true);
    expect(isDemoDisabledSection("notifications", true)).toBe(false);
    expect(isDemoDisabledSection("inventory", false)).toBe(false);
    expect(isDemoDisabledSection("punch-clock", false)).toBe(false);
  });

  it("disables Clover, QuBeyond, and ADP integration cards only on demo orgs", () => {
    expect(isDemoDisabledIntegration("clover", true)).toBe(true);
    expect(isDemoDisabledIntegration("qubeyond", true)).toBe(true);
    expect(isDemoDisabledIntegration("adp", true)).toBe(true);
    expect(isDemoDisabledIntegration("toast", true)).toBe(false);
    expect(isDemoDisabledIntegration("clover", false)).toBe(false);
    expect(isDemoDisabledIntegration("qubeyond", false)).toBe(false);
    expect(isDemoDisabledIntegration("adp", false)).toBe(false);
  });
});
