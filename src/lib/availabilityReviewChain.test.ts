import { describe, expect, it, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { fetchReviewPermissions, canReviewRequest, reviewHint, reviewChainErrorMessage } from "./availabilityReviewChain";

describe("availabilityReviewChain (client lookup of the server rule)", () => {
  beforeEach(() => rpc.mockReset());

  it("maps the RPC rows by request id", async () => {
    rpc.mockResolvedValue({
      data: [
        { request_id: "a", can_review: true, hint: null },
        { request_id: "b", can_review: false, hint: "Needs approval from an admin" },
      ],
      error: null,
    });
    const m = await fetchReviewPermissions(["a", "b", "a"]);
    expect(rpc).toHaveBeenCalledWith("availability_review_permissions", { _request_ids: ["a", "b"] });
    expect(canReviewRequest(m, "a")).toBe(true);
    expect(canReviewRequest(m, "b")).toBe(false);
    expect(reviewHint(m, "b")).toBe("Needs approval from an admin");
    expect(reviewHint(m, "a")).toBeNull();
  });

  it("falls back to allowed when the RPC is missing or errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    const m = await fetchReviewPermissions(["a"]);
    expect(m).toBeNull();
    expect(canReviewRequest(m, "a")).toBe(true);
    expect(await fetchReviewPermissions(["a"])).toBeNull();
  });

  it("treats unknown requests as allowed and skips the call for an empty list", async () => {
    expect(canReviewRequest({}, "zzz")).toBe(true);
    expect(await fetchReviewPermissions([])).toEqual({});
    expect(rpc).not.toHaveBeenCalled();
  });

  it("recognizes the server guard error", () => {
    expect(reviewChainErrorMessage({ code: "42501", message: "Needs approval from an org admin" })).toBe("Needs approval from an org admin");
    expect(reviewChainErrorMessage({ code: "23505", message: "dup" })).toBeNull();
    expect(reviewChainErrorMessage(null)).toBeNull();
  });
});
