import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), settings: { data: null as any, error: null as any } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => h.settings }) }) }),
  },
}));

import { blackoutHitFor, blackoutLines, findBlackoutConflicts, requestDays } from "./timeOffBlackouts";

beforeEach(() => { h.rpc.mockReset(); h.settings = { data: null, error: null }; });

describe("blackout helpers", () => {
  it("requestDays covers single and multi-day requests", () => {
    expect(requestDays("2026-12-30", "2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(requestDays("2026-12-24", null)).toEqual(["2026-12-24"]);
    expect(requestDays("2026-12-24", "2026-12-20")).toEqual(["2026-12-24"]);
  });
  it("blackoutHitFor keeps only dates inside the request", () => {
    expect(blackoutHitFor({ id: "sw", name: "Sewell" }, ["2026-12-25", "2027-01-01"], "2026-12-24", "2026-12-26"))
      .toEqual({ locationId: "sw", locationName: "Sewell", dates: ["2026-12-25"] });
    expect(blackoutHitFor({ id: "sw", name: "Sewell" }, ["2027-01-01"], "2026-12-24", null)).toBeNull();
  });
  it("blackoutLines names the store and dates", () => {
    expect(blackoutLines([{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-24", "2026-12-25"] }])).toEqual(["Sewell: Dec 24, Dec 25"]);
  });
});

describe("findBlackoutConflicts", () => {
  it("uses every store of the person from the server (0163)", async () => {
    h.rpc.mockResolvedValue({ data: [{ request_id: "r1", blackouts: [
      { location_id: "mh", location_name: "Mullica Hill", dates: ["2026-12-24"] },
      { location_id: "sw", location_name: "Sewell", dates: ["2026-12-25"] },
    ] }], error: null });
    const hits = await findBlackoutConflicts({ id: "r1", start_date: "2026-12-24", end_date: "2026-12-26" }, { id: "mh", name: "Mullica Hill" });
    expect(hits.map((x) => x.locationName)).toEqual(["Mullica Hill", "Sewell"]);
  });
  it("falls back to this store's blackout dates when 0163 is not applied", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    h.settings = { data: { blackout_dates: ["2026-12-25"] }, error: null };
    expect(await findBlackoutConflicts({ id: "r1", start_date: "2026-12-24", end_date: "2026-12-26" }, { id: "mh", name: "Mullica Hill" }))
      .toEqual([{ locationId: "mh", locationName: "Mullica Hill", dates: ["2026-12-25"] }]);
  });
  it("returns nothing when there is no blackout", async () => {
    h.rpc.mockResolvedValue({ data: [{ request_id: "r1", blackouts: [] }], error: null });
    expect(await findBlackoutConflicts({ id: "r1", start_date: "2026-12-24" }, null)).toEqual([]);
  });
});
