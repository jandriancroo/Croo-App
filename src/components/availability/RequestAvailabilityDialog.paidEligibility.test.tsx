import React from "react";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";

// RC-166: paid time off — location first, only that store's eligible dates can be picked, confirm names the store.
const h = vi.hoisted(() => ({
  insert: vi.fn(),
  insertError: null as null | { code: string; message: string },
  toastError: vi.fn(),
  rpc: vi.fn(),
  loc: { currentLocation: { id: "mh", name: "Mullica Hill" } },
}));

vi.mock("@/hooks/useLocation", () => ({ useLocation: () => h.loc }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: "crew_member", isSuperAdmin: false }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: (m: string) => h.toastError(m) } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: (fn: string, args: unknown) => h.rpc(fn, args),
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { blackout_dates: [] }, error: null }) }) }),
      insert: async (row: unknown) => { h.insert(table, row); return { error: h.insertError }; },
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

const now = new Date();
const iso = (d: Date) => format(d, "yyyy-MM-dd");
const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), n);
// Use days 1..(today) of the current month so they're all past/present.
const d1 = iso(day(1));
const todayIso = iso(now);
const rows = (loc: string, name: string, dates: string[]) => dates.map((d) => ({ location_id: loc, location_name: name, eligible_date: d }));

function dayButton(n: number) {
  const grid = within(screen.getByTestId("paid-date-picker")).getByRole("grid");
  return within(grid).getAllByRole("gridcell").find((b) => b.textContent === String(n) && !b.className.includes("day_outside"))!;
}
async function choosePaid() {
  fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "paid" } });
  await waitFor(() => expect(screen.queryByTestId("paid-location-loading")).toBeNull());
}

beforeEach(() => { h.insert.mockReset(); h.rpc.mockReset(); h.toastError.mockReset(); h.insertError = null; });
afterEach(cleanup);

describe("Request Time Off: paid eligibility by store (RC-166)", () => {
  it("one qualifying store: read-only location, only eligible days pickable, confirm names it, location_id = that store", async () => {
    h.rpc.mockResolvedValue({ data: rows("sw", "Sewell", [todayIso]), error: null });
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    expect(h.rpc).toHaveBeenCalledWith("paid_time_off_eligible_dates", expect.objectContaining({ _user_id: "u1", _to: todayIso }));
    expect(screen.getByTestId("paid-location-readonly").textContent).toBe("Sewell");
    expect(screen.queryByLabelText("Start Date")).toBeNull(); // calendar replaces the free date box
    if (now.getDate() > 1) expect(dayButton(1).hasAttribute("disabled")).toBe(true);
    const t = dayButton(now.getDate());
    expect(t.hasAttribute("disabled")).toBe(false);
    fireEvent.click(t);
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    expect(confirm.textContent).toContain("You're requesting paid time off from Sewell. Approve submitting this request to this location?");
    expect(within(confirm).getByTestId("paid-confirm-store").textContent).toBe("Sewell");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.insert.mock.calls[0][1]).toMatchObject({ request_type: "paid", location_id: "sw", start_date: todayIso });
  });

  it("several stores: location selector first; dates follow the chosen store; confirm offers only stores where every day qualifies", async () => {
    h.rpc.mockResolvedValue({ data: [...rows("gt", "Georgetown", [todayIso]), ...rows("mh", "Mullica Hill", [todayIso, d1]), ...rows("sw", "Sewell", [todayIso])], error: null });
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    const sel = screen.getAllByRole("combobox")[1] as HTMLSelectElement;
    expect(sel.value).toBe("mh"); // defaults to the store being viewed when it qualifies
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(["Georgetown", "Mullica Hill", "Sewell"]);
    if (now.getDate() > 1) {
      expect(dayButton(1).hasAttribute("disabled")).toBe(false); // eligible at Mullica Hill
      fireEvent.change(sel, { target: { value: "sw" } });
      expect(dayButton(1).hasAttribute("disabled")).toBe(true); // not at Sewell
      fireEvent.change(sel, { target: { value: "mh" } });
    }
    fireEvent.click(dayButton(now.getDate()));
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    const pick = within(confirm).getByRole("combobox") as HTMLSelectElement;
    expect(Array.from(pick.options).map((o) => o.value)).toEqual(["gt", "mh", "sw"]);
    fireEvent.change(pick, { target: { value: "gt" } });
    expect(confirm.textContent).toContain("You're requesting paid time off from Georgetown.");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.insert.mock.calls[0][1]).toMatchObject({ request_type: "paid", location_id: "gt" });
  });

  it("server save check (0165) refusal is shown with its store and dates", async () => {
    h.rpc.mockResolvedValue({ data: rows("sw", "Sewell", [todayIso]), error: null });
    const msg = "Not eligible for paid time off at Sewell on Dec 15, 2026: no published shift for this person at that store in the same pay period.";
    h.insertError = { code: "23514", message: msg };
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    fireEvent.click(dayButton(now.getDate()));
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await screen.findByTestId("paid-store-confirm");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith(msg));
  });

  it("no qualifying store: explains why and Submit stays off", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    expect(screen.getByTestId("paid-no-eligible").textContent).toMatch(/published shift at the store in the same pay period/);
    expect((screen.getByRole("button", { name: "Submit Request" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("0164 not applied: falls back to the store being viewed with the free date box", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: todayIso } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    expect(confirm.textContent).toContain("from Mullica Hill.");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.insert.mock.calls[0][1]).toMatchObject({ location_id: "mh" });
  });

  it("unpaid: no store pick, no eligibility call, no dialog", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: todayIso } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.rpc).not.toHaveBeenCalled();
    expect(screen.queryByTestId("paid-location-readonly")).toBeNull();
    expect(screen.queryByTestId("paid-store-confirm")).toBeNull();
    expect(h.insert.mock.calls[0][1]).toMatchObject({ request_type: "unpaid" });
  });
});
