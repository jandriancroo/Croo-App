import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles", formatStore: () => "" }) }));

import { AvailabilityRequestCard } from "./AvailabilityRequestCard";

const request: any = {
  id: "r1", user_id: "u1", location_id: "sw", request_type: "unpaid", time_scope: "full_day",
  start_date: "2026-12-24", end_date: null, start_time: null, end_time: null, hours_requested: 8,
  status: "pending", denial_reason: null, notes: null, created_at: "2026-12-15T20:00:00Z", edited_by: null, edited_at: null,
  profiles: { full_name: "Aidan Smith", nickname: null, profile_photo_url: null },
};

function renderCard(storeLabel?: string | null, decisionLabel?: string | null) {
  return render(
    <AvailabilityRequestCard
      request={request} canApproveRequests userId="m1" storeLabel={storeLabel} decisionLabel={decisionLabel}
      formatTimeScope={() => "Full day"} formatDayOfWeek={() => "Thu"} formatRequestedDate={() => "Dec 15"}
      onSetStatus={() => {}} onEdit={() => {}} onEmployeeEdit={() => {}} onDelete={() => {}}
    />,
  );
}

afterEach(cleanup);

describe("AvailabilityRequestCard store label (RC-147)", () => {
  it("shows which store a cross-store request was submitted at", () => {
    renderCard("Submitted at Sewell");
    expect(screen.getAllByTestId("request-store-label").map((n) => n.textContent)).toEqual(["Submitted at Sewell", "Submitted at Sewell"]);
  });
  it("shows nothing for this store's own requests", () => {
    renderCard(null);
    expect(screen.queryByTestId("request-store-label")).toBeNull();
  });
  it("shows 'Approved at <Store> by <Name>'", () => {
    renderCard(null, "Approved at Sewell by Desiree Martinez");
    expect(screen.getAllByTestId("request-decision-label")[0].textContent).toBe("Approved at Sewell by Desiree Martinez");
  });
});
