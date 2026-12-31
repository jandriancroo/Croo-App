import React from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

const h = vi.hoisted(() => ({
  insert: vi.fn(),
  error: null as unknown,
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
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { blackout_dates: [] }, error: null }) }) }),
      insert: async (row: unknown) => { h.insert(table, row); return { error: h.error }; },
    }),
  },
}));

import { RequestAvailabilityDialog } from "./RequestAvailabilityDialog";

const onOpenChange = vi.fn();
const onSuccess = vi.fn();

async function submit() {
  render(<RequestAvailabilityDialog open onOpenChange={onOpenChange} onSuccess={onSuccess} />);
  await waitFor(() => expect(screen.getByLabelText("Start Date")).toBeTruthy());
  await new Promise((r) => setTimeout(r, 20));
  const day = "2099-01-15";
  fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: day } });
  fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
  await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
}

beforeEach(() => {
  vi.clearAllMocks();
  h.error = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const duplicateMessage = "You already have a time-off request for this date. Edit or withdraw the existing request in Availability instead.";

describe("Request Time Off: submission errors", () => {
  it.each([
    [{ code: "23505", message: "A time-off request already exists for this date range" }, duplicateMessage],
    [{ code: "23505" }, duplicateMessage],
    [{ code: "23514", message: "Not eligible for paid time off at Sewell" }, "Not eligible for paid time off at Sewell"],
    [{ code: "42501", message: "Only an org admin can override paid time off eligibility" }, "Only an org admin can override paid time off eligibility"],
    [{ code: "42501", message: "Permission denied" }, "Failed to submit request"],
    [{ message: "A time-off request already exists for this date range" }, "Failed to submit request"],
    [new Error("Network error"), "Failed to submit request"],
  ])("shows the appropriate error for %j", async (error, expected) => {
    h.error = error;
    await submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expected));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("still submits a successful request", async () => {
    await submit();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Availability request submitted"));
    expect(toast.error).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
