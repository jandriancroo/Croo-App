import React from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Blackout-date time-off auto-deny (Jordan, Dec 16 2026).
const h = vi.hoisted(() => ({
  insert: vi.fn(),
  blackouts: [] as string[],
  loc: { currentLocation: { id: "sw", name: "Sewell" } },
}));

vi.mock("@/hooks/useLocation", () => ({ useLocation: () => h.loc }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: "crew_member", isSuperAdmin: false }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({
  useLocationTimezone: () => ({ timezone: "America/Los_Angeles", formatStore: () => "" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { blackout_dates: h.blackouts }, error: null }) }) }),
      insert: async (row: unknown) => { h.insert(table, row); return { error: null }; },
    }),
  },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <select value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
}));

import { RequestAvailabilityDialog } from "./RequestAvailabilityDialog";
import { AvailabilityRequestCard } from "./AvailabilityRequestCard";
import { blackoutDaysInRequest, isAutoDeniedRequest, requestedCalendarDays } from "@/lib/timeOffAutoDeny";

const iso = (d: Date) =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

function setup() {
  render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={vi.fn()} />);
}
async function loaded() {
  // let the settings fetch settle
  await waitFor(() => expect(screen.getByLabelText("Start Date")).toBeTruthy());
  await new Promise((r) => setTimeout(r, 20));
}

beforeEach(() => { h.insert.mockReset(); h.blackouts = []; });
afterEach(cleanup);

describe("Request Time Off: blackout dates auto-deny", () => {
  it("blackout-date request is saved as denied with the auto-denied marker", async () => {
    const day = inDays(10);
    h.blackouts = [day];
    setup();
    await loaded();
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: day } });
    await screen.findByText(/will be auto-denied/);
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    const row = h.insert.mock.calls[0][1] as any;
    expect(h.insert.mock.calls[0][0]).toBe("availability_requests");
    expect(row.status).toBe("denied");
    expect(row.denial_reason).toMatch(/^Auto-denied: blackout date/);
    expect(row.reviewed_at).toBeTruthy();
    expect(isAutoDeniedRequest(row)).toBe(true);
  });

  it("multi-day request with one blackout day inside is auto-denied", async () => {
    h.blackouts = [inDays(12)];
    setup();
    await loaded();
    fireEvent.change(screen.getAllByRole("combobox")[1], { target: { value: "multi_day" } });
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: inDays(10) } });
    fireEvent.change(screen.getByLabelText("End Date"), { target: { value: inDays(14) } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    const row = h.insert.mock.calls[0][1] as any;
    expect(row.status).toBe("denied");
    expect(row.denial_reason).toMatch(/^Auto-denied: blackout date/);
  });

  it("non-blackout request still goes in as pending", async () => {
    h.blackouts = [inDays(20)];
    setup();
    await loaded();
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: inDays(10) } });
    expect(screen.queryByText(/blackout/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    const row = h.insert.mock.calls[0][1] as any;
    expect(row.status).toBe("pending");
    expect(row.denial_reason).toBeNull();
  });
});

describe("blackout day helpers", () => {
  it("lists calendar days across a month end and matches string blackout dates", () => {
    expect(requestedCalendarDays("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(blackoutDaysInRequest(["2026-12-24", "2026-12-31"], "2026-12-23", "2026-12-26")).toEqual(["2026-12-24"]);
    expect(blackoutDaysInRequest(["2026-12-24"], "2026-12-25")).toEqual([]);
  });
  it("a manager denial is not auto-denied; an approved auto-deny no longer shows", () => {
    expect(isAutoDeniedRequest({ status: "denied", denial_reason: "Short staffed" })).toBe(false);
    expect(isAutoDeniedRequest({ status: "denied", denial_reason: null })).toBe(false);
    expect(isAutoDeniedRequest({ status: "approved", denial_reason: "Auto-denied: blackout date (Dec 24)." })).toBe(false);
    expect(isAutoDeniedRequest({ status: "denied", denial_reason: "Auto-denied: blackout date (Dec 24)." })).toBe(true);
  });
});

describe("AvailabilityRequestCard auto-denied label", () => {
  const base: any = {
    id: "r1", user_id: "u1", location_id: "sw", request_type: "unpaid", time_scope: "full_day",
    start_date: "2026-12-24", end_date: null, start_time: null, end_time: null, hours_requested: 8,
    status: "denied", denial_reason: null, notes: null, created_at: "2026-12-15T20:00:00Z", edited_by: null, edited_at: null,
    profiles: { full_name: "Aidan Smith", nickname: null, profile_photo_url: null },
  };
  const card = (request: any) =>
    render(
      <AvailabilityRequestCard
        request={request} canApproveRequests userId="m1"
        formatTimeScope={() => "Full day"} formatDayOfWeek={() => "Thu"} formatRequestedDate={() => "Dec 15"}
        onSetStatus={() => {}} onEdit={() => {}} onEmployeeEdit={() => {}} onDelete={() => {}}
      />,
    );
  it("shows Auto-denied on a blackout auto-deny (mobile and desktop layouts)", () => {
    card({ ...base, denial_reason: "Auto-denied: blackout date (Dec 24). Time off isn't available on blackout dates." });
    const labels = screen.getAllByTestId("request-auto-denied-label");
    expect(labels).toHaveLength(2);
    expect(labels[0].textContent).toBe("Auto-denied · blackout date");
  });
  it("shows Auto-denied on an existing past-cutoff auto-deny too", () => {
    card({ ...base, denial_reason: "Auto-denied: submitted after the 14 days before week start, 5:00 PM cutoff for the week of Dec 21. A manager can still approve in Availability." });
    const labels = screen.getAllByTestId("request-auto-denied-label");
    expect(labels).toHaveLength(2);
    expect(labels[0].textContent).toBe("Auto-denied");
  });
  it("does not show it on a manual denial", () => {
    card({ ...base, denial_reason: "Short staffed" });
    expect(screen.queryByTestId("request-auto-denied-label")).toBeNull();
  });
});
