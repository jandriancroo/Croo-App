// Viewer in Pacific, store in Central: Toast "last fetch" shows store time (was hard-coded Pacific).
process.env.TZ = "America/Los_Angeles";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}), functions: { invoke: async () => ({}) } } }));

import { lastLine } from "./ToastIntegrationCard";

const row = { sale_date: "2026-12-14", net_sales: 1234.5, fetched_at: "2026-12-15T02:04:00Z" };

describe("Toast last fetch line", () => {
  it("uses the store's zone (Central)", () => {
    expect(lastLine("Live check", row, "America/Chicago")).toBe("Live check: 2026-12-14 · $1234.50 (updated Dec 14, 8:04 PM)");
  });
  it("falls back to the viewer zone before the store zone loads", () => {
    expect(lastLine("Live check", row, null)).toContain("updated Dec 14, 6:04 PM");
  });
  it("shows not yet with no row", () => {
    expect(lastLine("Live check", null, "America/Chicago")).toBe("Live check: not yet");
  });
});
