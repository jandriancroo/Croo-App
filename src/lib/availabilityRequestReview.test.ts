import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), update: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "m1" } } }) },
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({ update: (p: unknown) => { h.update(p); return { eq: async (...a: unknown[]) => { h.eq(...a); return { error: null }; } }; } }),
  },
}));

import { reviewAvailabilityRequest } from "./availabilityRequestReview";
import { decisionLabel } from "./multiStoreTimeOff";

beforeEach(() => { h.rpc.mockReset(); h.update.mockReset(); h.eq.mockReset(); });

describe("reviewAvailabilityRequest (RC-147 decision store)", () => {
  it("approve sends the store the manager is in through decide_time_off_request", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await reviewAvailabilityRequest("r1", "approved", { decisionLocationId: "sw" })).toBe("m1");
    expect(h.rpc).toHaveBeenCalledWith("decide_time_off_request", { _request_id: "r1", _status: "approved", _decision_location_id: "sw", _denial_reason: null });
    expect(h.update).not.toHaveBeenCalled();
  });
  it("deny passes the reason", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    await reviewAvailabilityRequest("r1", "denied", { decisionLocationId: "sw", denialReason: "Short staffed" });
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ _status: "denied", _denial_reason: "Short staffed" });
  });
  it("falls back to the original update when 0163 is not applied", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await reviewAvailabilityRequest("r1", "approved", { decisionLocationId: "sw" });
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ status: "approved", reviewed_by: "m1" }));
    expect(h.update.mock.calls[0][0]).not.toHaveProperty("denial_reason");
    expect(h.eq).toHaveBeenCalledWith("id", "r1");
  });
  it("a chain refusal is thrown, not retried", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Needs approval from an admin" } });
    await expect(reviewAvailabilityRequest("r1", "approved")).rejects.toMatchObject({ code: "42501" });
    expect(h.update).not.toHaveBeenCalled();
  });
  it("back to pending keeps the original write", async () => {
    await reviewAvailabilityRequest("r1", "pending" as any);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }));
  });
});

describe("decisionLabel", () => {
  const base = { requestId: "r1", submittedLocationId: "mh", submittedLocationName: "Mullica Hill", decisionLocationId: "sw", decidedAt: null, blackouts: [] };
  it("says where and who", () => {
    expect(decisionLabel({ ...base, decidedAction: "approved", decidedByName: "Desiree Martinez", decisionLocationName: "Sewell" }, "approved"))
      .toBe("Approved at Sewell by Desiree Martinez");
    expect(decisionLabel({ ...base, decidedAction: "denied", decidedByName: null, decisionLocationName: "Sewell" }, "denied")).toBe("Denied at Sewell");
  });
  it("is null when unknown or out of date", () => {
    expect(decisionLabel(undefined)).toBeNull();
    expect(decisionLabel({ ...base, decidedAction: "approved", decidedByName: "A", decisionLocationName: "Sewell" }, "pending")).toBeNull();
  });
});
