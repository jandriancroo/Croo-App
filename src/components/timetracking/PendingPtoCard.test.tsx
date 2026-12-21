import React from "react";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as any[], ops: [] as any[], review: vi.fn(), warnings: { blackouts: [] as any[], overlaps: [] as any[] } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const b: any = {};
      for (const op of ["select", "eq", "in", "lte", "order"]) b[op] = (...a: unknown[]) => { h.ops.push([op, ...a]); return b; };
      b.then = (res: (v: unknown) => void) => res({ data: h.rows, error: null });
      return b;
    },
  },
}));
vi.mock("@/lib/availabilityRequestReview", () => ({ reviewAvailabilityRequest: (...a: unknown[]) => h.review(...a) }));
vi.mock("@/lib/availabilityReviewChain", () => ({
  useAvailabilityReviewPermissions: () => null, canReviewRequest: () => true, reviewHint: () => null, reviewChainErrorMessage: () => null,
}));
vi.mock("@/components/availability/BlackoutApproveDialog", () => ({
  findApprovalWarnings: async () => h.warnings,
  hasApprovalWarnings: (w: any) => !!w && (w.blackouts.length > 0 || w.overlaps.length > 0),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PendingPtoCard, pendingPtoInPeriod } from "./PendingPtoCard";

const renderCard = (onChanged = vi.fn()) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PendingPtoCard locationId="mh" locationName="Mullica Hill" start="2026-12-07" end="2026-12-20" names={{ u1: "Aidan R" }} onChanged={onChanged} />
    </QueryClientProvider>,
  );
  return onChanged;
};

beforeEach(() => {
  h.ops = [];
  h.review.mockReset().mockResolvedValue("m1");
  h.warnings = { blackouts: [], overlaps: [] };
  h.rows = [
    { id: "r1", user_id: "u1", start_date: "2026-12-10", end_date: null, request_type: "paid", hours_requested: 8 },
    { id: "r2", user_id: "u2", start_date: "2026-12-01", end_date: "2026-12-03", request_type: "paid", hours_requested: 24, profiles: { full_name: "Out Of Period" } },
    { id: "r3", user_id: "u3", start_date: "2026-12-05", end_date: "2026-12-08", request_type: "sick", hours_requested: 16, profiles: { full_name: "Spans In" } },
  ];
});
afterEach(cleanup);

describe("close-out: pending paid time off card (RC-166)", () => {
  it("asks only for pending PAID requests tied to this store; lists those with days in the period", async () => {
    renderCard();
    const rows = await screen.findAllByTestId("pending-pto-row");
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("Aidan R"), expect.stringContaining("Spans In")]);
    expect(h.ops).toEqual(expect.arrayContaining([["eq", "location_id", "mh"], ["eq", "status", "pending"], ["in", "request_type", ["paid", "vacation", "sick"]]]));
    expect(pendingPtoInPeriod(h.rows, "2026-12-07", "2026-12-20").map((r) => r.id)).toEqual(["r1", "r3"]);
  });
  it("Approve with no warnings decides right away with this store", async () => {
    const onChanged = renderCard();
    const row = (await screen.findAllByTestId("pending-pto-row"))[0];
    fireEvent.click(within(row).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(h.review).toHaveBeenCalledWith("r1", "approved", { decisionLocationId: "mh" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
  it("Approve with a blackout/overlap warns first; 'Approve anyway' decides, Cancel doesn't", async () => {
    h.warnings = { blackouts: [{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-10"] }], overlaps: [{ kind: "shift", locationName: "Sewell", date: "2026-12-10", startTime: "10:00", endTime: "16:00", requestType: null, status: "published" }] };
    renderCard();
    const row = (await screen.findAllByTestId("pending-pto-row"))[0];
    fireEvent.click(within(row).getByRole("button", { name: "Approve" }));
    const box = await screen.findByTestId("pending-pto-warning");
    expect(box.textContent).toContain("Sewell: Dec 10");
    expect(box.textContent).toContain("Shift at Sewell: Dec 10, 10 AM–4 PM");
    fireEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(h.review).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: "Approve" }));
    fireEvent.click(within(await screen.findByTestId("pending-pto-warning")).getByRole("button", { name: "Approve anyway" }));
    await waitFor(() => expect(h.review).toHaveBeenCalledWith("r1", "approved", { decisionLocationId: "mh" }));
  });
  it("Deny decides without warnings", async () => {
    h.warnings = { blackouts: [{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-10"] }], overlaps: [] };
    renderCard();
    const row = (await screen.findAllByTestId("pending-pto-row"))[0];
    fireEvent.click(within(row).getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(h.review).toHaveBeenCalledWith("r1", "denied", { decisionLocationId: "mh" }));
    expect(screen.queryByTestId("pending-pto-warning")).toBeNull();
  });
  it("nothing pending: no card", async () => {
    h.rows = [];
    renderCard();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("pending-pto-card")).toBeNull();
  });
});
