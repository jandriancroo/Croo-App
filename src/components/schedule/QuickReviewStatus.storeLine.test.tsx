import React from "react";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  loc: { currentLocation: { id: "mh", name: "Mullica Hill" }, locations: [{ id: "mh", name: "Mullica Hill" }] as { id: string; name: string }[] },
}));

vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ canApproveRequests: true }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => h.loc }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TimeOffRequestDetails } from "./BlockedDayDetails";

function renderCard(locationId: string | null, status = "approved") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TimeOffRequestDetails request={{ id: "r1", status, request_type: "unpaid", time_scope: "full_day", start_date: "2026-12-24", location_id: locationId }} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.rpc.mockReset();
  h.loc.locations = [{ id: "mh", name: "Mullica Hill" }];
});
afterEach(cleanup);

describe("schedule time-off card: submitted-at store (RC-147)", () => {
  it("decided card byline names the store the manager decided from", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "time_off_request_store_info"
        ? { data: [{ request_id: "r1", submitted_location_id: "mh", decided_action: "approved", decided_by_name: "Desiree Martinez", decision_location_name: "Sewell", blackouts: [] }], error: null }
        : { data: [], error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <TimeOffRequestDetails request={{ id: "r1", status: "approved", request_type: "unpaid", time_scope: "full_day", start_date: "2026-12-24", location_id: "mh", reviewed_by: "m1", reviewed_at: "2026-12-15T20:00:00Z" }} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(document.querySelector("[data-quick-review-byline]")?.textContent).toMatch(/^Approved at Sewell( by .+)? · Dec 15$/));
  });
  it("names the other store from the server", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "time_off_request_store_info"
        ? { data: [{ request_id: "r1", submitted_location_id: "sw", submitted_location_name: "Sewell", blackouts: [] }], error: null }
        : { data: [], error: null });
    renderCard("sw");
    await waitFor(() => expect(document.querySelector("[data-quick-review-store]")?.textContent).toBe("Submitted at Sewell"));
  });
  it("falls back to my own store list when 0163 is not applied", async () => {
    h.loc.locations = [{ id: "mh", name: "Mullica Hill" }, { id: "sw", name: "Sewell" }];
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    renderCard("sw");
    expect(document.querySelector("[data-quick-review-store]")?.textContent).toBe("Submitted at Sewell");
  });
  it("shows no store line for this store's own pending request and asks nothing extra", () => {
    renderCard("mh", "pending");
    expect(document.querySelector("[data-quick-review-store]")).toBeNull();
    expect(h.rpc).not.toHaveBeenCalledWith("time_off_request_store_info", expect.anything());
  });
});
