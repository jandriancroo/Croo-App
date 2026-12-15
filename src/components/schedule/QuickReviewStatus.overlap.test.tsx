import React from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), review: vi.fn() }));

vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ canApproveRequests: true }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "mh", name: "Mullica Hill" }, locations: [] }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  },
}));
vi.mock("@/lib/availabilityRequestReview", () => ({ reviewAvailabilityRequest: (...a: unknown[]) => h.review(...a) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TimeOffRequestDetails } from "./BlockedDayDetails";

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TimeOffRequestDetails request={{ id: "r1", status: "pending", request_type: "unpaid", time_scope: "multi_day", start_date: "2026-12-24", end_date: "2026-12-26", location_id: "mh" }} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.review.mockReset().mockResolvedValue("m1");
  h.rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fn === "availability_review_permissions") return { data: [{ request_id: "r1", can_review: true, hint: null }], error: null };
    if (fn === "time_off_request_store_info") return { data: [{ request_id: "r1", submitted_location_id: "mh", blackouts: [] }], error: null };
    if (fn === "time_off_request_overlaps") return { data: [{ kind: "shift", location_name: "Sewell", overlap_date: "2026-12-25", start_time: "10:00:00", end_time: "16:00:00", status: "published" }], error: null };
    return { data: null, error: null };
  });
});
afterEach(cleanup);

describe("schedule card overlap warning (RC-166)", () => {
  it("lists the overlapping shift at another store and approves only after 'Approve anyway'", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    const box = await waitFor(() => {
      const el = document.querySelector("[data-quick-review-overlap]");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(box.textContent).toContain("Shift at Sewell: Dec 25, 10 AM–4 PM");
    expect(document.body.textContent).not.toContain("Blackout date.");
    expect(h.review).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Approve anyway" }));
    await waitFor(() => expect(h.review).toHaveBeenCalledTimes(1));
  });
  it("Cancel clears the warning and leaves it pending; Deny never warns", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    await waitFor(() => expect(document.querySelector("[data-quick-review-overlap]")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector("[data-quick-review-overlap]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Deny$/ }));
    await waitFor(() => expect(h.review).toHaveBeenCalledTimes(1));
    expect(h.review.mock.calls[0][1]).toBe("denied");
  });
});
