import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => h.rpc(...a) } }));

import { chunk, fetchTimeOffStoreInfo, isMissingDbFunction, mergeById, submittedAtLabel, withdrawTimeOffRequest } from "./multiStoreTimeOff";

beforeEach(() => h.rpc.mockReset());

describe("submittedAtLabel", () => {
  it("is null for this store or missing ids", () => {
    expect(submittedAtLabel("mh", "mh")).toBeNull();
    expect(submittedAtLabel(null, "mh")).toBeNull();
    expect(submittedAtLabel("mh", null)).toBeNull();
  });
  it("names the other store: server name, then my store list, then generic", () => {
    expect(submittedAtLabel("sw", "mh", { serverName: "Sewell" })).toBe("Submitted at Sewell");
    expect(submittedAtLabel("sw", "mh", { myLocations: [{ id: "sw", name: "Sewell" }] })).toBe("Submitted at Sewell");
    expect(submittedAtLabel("sw", "mh")).toBe("Submitted at another store");
  });
});

describe("helpers", () => {
  it("mergeById keeps own rows and adds only new ids", () => {
    expect(mergeById([{ id: "a", v: 1 }], [{ id: "a", v: 2 }, { id: "b", v: 3 }])).toEqual([{ id: "a", v: 1 }, { id: "b", v: 3 }]);
  });
  it("chunk splits lists", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
  it("isMissingDbFunction spots a missing function / migration", () => {
    expect(isMissingDbFunction({ code: "PGRST202", message: "x" })).toBe(true);
    expect(isMissingDbFunction({ code: "42883" })).toBe(true);
    expect(isMissingDbFunction({ message: "Could not find the function public.decide_time_off_request" })).toBe(true);
    expect(isMissingDbFunction({ code: "42501", message: "Needs approval from an admin" })).toBe(false);
    expect(isMissingDbFunction(null)).toBe(false);
  });
});

describe("fetchTimeOffStoreInfo", () => {
  it("returns null when the function is not there (falls back to single-store)", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    expect(await fetchTimeOffStoreInfo(["r1"])).toBeNull();
  });
  it("maps rows and drops empty blackout entries", async () => {
    h.rpc.mockResolvedValue({
      data: [{
        request_id: "r1", submitted_location_id: "mh", submitted_location_name: "Mullica Hill",
        decided_action: "approved", decided_by_name: "Desiree Martinez", decision_location_id: "sw",
        decision_location_name: "Sewell", decided_at: "2026-12-15T20:00:00Z",
        blackouts: [{ location_id: "sw", location_name: "Sewell", dates: ["2026-12-25", "2026-12-24"] }, { location_id: "x", location_name: "X", dates: [] }],
      }],
      error: null,
    });
    const map = await fetchTimeOffStoreInfo(["r1", "r1"]);
    expect(h.rpc).toHaveBeenCalledWith("time_off_request_store_info", { _request_ids: ["r1"] });
    expect(map!.r1).toMatchObject({
      submittedLocationName: "Mullica Hill", decidedAction: "approved", decisionLocationName: "Sewell", decidedByName: "Desiree Martinez",
      blackouts: [{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-24", "2026-12-25"] }],
    });
  });
  it("skips the call for an empty list", async () => {
    expect(await fetchTimeOffStoreInfo([])).toEqual({});
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("withdrawTimeOffRequest", () => {
  it("sends the store acted from (0163)", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    await withdrawTimeOffRequest("r1", "sw");
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("withdraw_availability_request", { _request_id: "r1", _decision_location_id: "sw" });
  });
  it("falls back to the original 1-argument call when 0163 is not applied", async () => {
    h.rpc
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function" } })
      .mockResolvedValueOnce({ data: null, error: null });
    await withdrawTimeOffRequest("r1", "sw");
    expect(h.rpc).toHaveBeenLastCalledWith("withdraw_availability_request", { _request_id: "r1" });
  });
  it("passes a permission error straight through (no retry)", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "You don't have permission to withdraw this request" } });
    await expect(withdrawTimeOffRequest("r1", "sw")).rejects.toMatchObject({ message: /permission/ });
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
});
