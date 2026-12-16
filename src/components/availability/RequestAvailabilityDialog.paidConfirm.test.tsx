import React from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ insert: vi.fn(), loc: { currentLocation: { id: "sw", name: "Sewell" } } }));

vi.mock("@/hooks/useLocation", () => ({ useLocation: () => h.loc })); // stable object, like the real context
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: "crew_member", isSuperAdmin: false }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { blackout_dates: [] }, error: null }) }) }),
      insert: async (row: unknown) => { h.insert(table, row); return { error: null }; },
    }),
  },
}));
// Native <select> stand-in for the Radix Select (jsdom can't drive Radix's pointer-based picker).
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

function setup() {
  const onSuccess = vi.fn();
  render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={onSuccess} />);
  return { onSuccess };
}
const today = new Date().toISOString().slice(0, 10);

beforeEach(() => h.insert.mockReset());
afterEach(cleanup);

describe("Request Time Off: paid store confirmation (RC-147)", () => {
  it("paid: asks first, naming the store, and submits only after confirming", async () => {
    setup();
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "paid" } });
    await waitFor(() => expect(screen.queryByTestId("paid-location-loading")).toBeNull()); // RC-166 check (falls back here)
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: today } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    expect(confirm.textContent).toContain("You're requesting paid time off from Sewell. Approve submitting this request to this location?");
    expect(h.insert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.insert.mock.calls[0][1]).toMatchObject({ request_type: "paid", location_id: "sw", user_id: "u1" });
  });
  it("paid: Cancel does not submit", async () => {
    setup();
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "paid" } });
    await waitFor(() => expect(screen.queryByTestId("paid-location-loading")).toBeNull()); // RC-166 check (falls back here)
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: today } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await screen.findByTestId("paid-store-confirm");
    const cancels = screen.getAllByRole("button", { name: "Cancel" });
    fireEvent.click(cancels[cancels.length - 1]); // the confirmation's Cancel (the form has its own)
    await waitFor(() => expect(screen.queryByTestId("paid-store-confirm")).toBeNull());
    expect(h.insert).not.toHaveBeenCalled();
  });
  it("unpaid: no confirmation, submits straight away", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: today } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("paid-store-confirm")).toBeNull();
    expect(h.insert.mock.calls[0][1]).toMatchObject({ request_type: "unpaid", location_id: "sw" });
  });
});
