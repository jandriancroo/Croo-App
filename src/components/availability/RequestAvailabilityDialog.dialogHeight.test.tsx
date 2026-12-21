import React from "react";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";

// RC-166 item 8: org admin / super admin can file paid time off for someone else and/or override eligibility
// with a reason; that goes through 0165 submit_paid_time_off_override (logged). Nobody else sees it.
const h = vi.hoisted(() => ({
  insert: vi.fn(),
  rpc: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  role: { role: "org_admin" as string | null, isSuperAdmin: false },
  stores: {} as Record<string, { location_id: string; locations: { name: string } }[]>,
  eligible: {} as Record<string, any[]>,
  submitError: null as null | { code?: string; message: string },
}));

vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "mh", name: "Mullica Hill" } }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => h.role }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("sonner", () => ({ toast: { success: (m: string) => h.toastSuccess(m), error: (m: string) => h.toastError(m) } }));
vi.mock("@/lib/multiStoreTimeOff", async (orig) => ({ ...(await orig<any>()), fetchStoreUserIds: async () => ["u1", "u2"] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (fn: string, args: any) => {
      h.rpc(fn, args);
      if (fn === "paid_time_off_eligible_dates") return { data: h.eligible[args._user_id] ?? [], error: null };
      if (fn === "submit_paid_time_off_override") return { data: h.submitError ? null : "new-id", error: h.submitError };
      return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const b: any = {
        select: () => b,
        eq: (k: string, v: unknown) => { filters[k] = v; return b; },
        in: () => b,
        maybeSingle: async () => ({ data: { blackout_dates: [] }, error: null }),
        insert: async (row: unknown) => { h.insert(table, row); return { error: null }; },
        then: (res: (v: unknown) => void) => {
          if (table === "profiles") return res({ data: [{ id: "u1", full_name: "Jordan A" }, { id: "u2", full_name: "Bo Smith" }], error: null });
          if (table === "user_locations") return res({ data: h.stores[String(filters.user_id)] ?? [], error: null });
          return res({ data: [], error: null });
        },
      };
      return b;
    },
  },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <select value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>
  ),
  SelectTrigger: (p: any) => <span data-testid={p["data-testid"] ? p["data-testid"] + "-trigger" : undefined} />,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
}));

import { RequestAvailabilityDialog } from "./RequestAvailabilityDialog";

const now = new Date();
const todayIso = format(now, "yyyy-MM-dd");
const rows = (loc: string, name: string, dates: string[]) => dates.map((d) => ({ location_id: loc, location_name: name, eligible_date: d }));
const store = (id: string, name: string) => ({ location_id: id, locations: { name } });

function dayButton(n: number) {
  const grid = within(screen.getByTestId("paid-date-picker")).getByRole("grid");
  return within(grid).getAllByRole("gridcell").find((b) => b.textContent === String(n) && !b.className.includes("day_outside"))!;
}
const selectWithOption = (value: string) =>
  screen.getAllByRole("combobox").find((s) => Array.from((s as HTMLSelectElement).options).some((o) => o.value === value)) as HTMLSelectElement;
async function choosePaid() {
  fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "paid" } });
  await waitFor(() => expect(screen.queryByTestId("paid-location-loading")).toBeNull());
}
const submitCalls = () => h.rpc.mock.calls.filter((c) => c[0] === "submit_paid_time_off_override");

beforeEach(() => {
  h.insert.mockReset(); h.rpc.mockReset(); h.toastError.mockReset(); h.toastSuccess.mockReset();
  h.role = { role: "org_admin", isSuperAdmin: false };
  h.submitError = null;
  h.stores = { u1: [store("mh", "Mullica Hill"), store("sw", "Sewell")], u2: [store("gt", "Georgetown"), store("mh", "Mullica Hill")] };
  h.eligible = { u1: rows("sw", "Sewell", [todayIso]), u2: rows("gt", "Georgetown", [todayIso]) };
});
afterEach(cleanup);

// RC-167: the Request Time Off card must fit the screen (MacBook Air 1280x800 and phones). It had no max
// height, so the new paid flow (location + calendar + admin 'Request for') grew past the laptop screen and
// pushed Cancel / Submit off it. Now: capped at 90dvh, only the form scrolls, header + buttons stay visible.
describe("Request Time Off: dialog fits the screen (RC-167)", () => {
  const dialog = () => screen.getByTestId("request-time-off-dialog");

  it("caps the card at 90dvh and keeps the iPhone Duo popup", () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    const c = dialog().className.split(/\s+/);
    expect(c).toContain("max-h-[90dvh]");
    expect(c).toContain("overflow-hidden");
    expect(c).toEqual(expect.arrayContaining(["app-dialog", "flex", "flex-col"])); // RC-168 AppDialog template
    expect(c).toContain("duo-popup");
  });

  it("paid admin view: only the form body scrolls; title and Cancel / Submit sit outside the scroll area; 'Request for' stays", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    const body = screen.getByTestId("request-time-off-body");
    expect(body.className.split(/\s+/)).toEqual(expect.arrayContaining(["overflow-y-auto", "min-h-0"]));
    expect(within(body).getByTestId("paid-admin-override")).toBeTruthy();
    expect(within(body).getByText("Request for")).toBeTruthy();
    expect(within(body).getByTestId("paid-date-picker")).toBeTruthy();
    expect(body.contains(screen.getByText("Request Time Off"))).toBe(false);
    expect(body.contains(screen.getByRole("button", { name: "Submit Request" }))).toBe(false);
    expect(body.contains(screen.getByRole("button", { name: "Cancel" }))).toBe(false);
    expect(dialog().contains(screen.getByRole("button", { name: "Submit Request" }))).toBe(true);
  });

  it("RC-167b: scroll body has room for the 4px focus ring on every side, fields keep their width", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    const body = screen.getByTestId("request-time-off-body");
    const c = body.className.split(/\s+/);
    // 8px side padding = ring room; -mx-2 pulls the scroll edges out so fields stay full width.
    expect(c).toEqual(expect.arrayContaining(["px-2", "-mx-2", "py-2", "overflow-y-auto", "overscroll-contain"]));
    // the height cap, pinned header/footer layout and Duo popup from RC-167 stay
    const d = dialog().className.split(/\s+/);
    expect(d).toEqual(expect.arrayContaining(["max-h-[90dvh]", "app-dialog", "flex-col", "overflow-hidden", "duo-popup"]));
  });

  it("RC-168: paid with a store picked = two columns on laptop (form left, calendar right, legend under it); phones stack", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    const layout0 = screen.getByTestId("request-time-off-layout");
    expect(layout0.className).not.toContain("md:grid-cols"); // unpaid: one column, normal width
    expect(dialog().className).not.toContain("md:max-w-[760px]");
    await choosePaid();
    const layout = screen.getByTestId("request-time-off-layout");
    expect(layout.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "md:grid-cols-[minmax(0,1fr)_300px]"]));
    expect(dialog().className).toContain("md:max-w-[760px]");
    const cal = screen.getByTestId("paid-date-picker");
    expect(cal.className.split(/\s+/)).toEqual(expect.arrayContaining(["items-center", "md:col-start-2", "md:row-span-2"]));
    expect(within(cal).getByTestId("paid-calendar-legend").textContent).toMatch(/Grayed-out days don't qualify here|Override is on/);
    expect(screen.getByTestId("paid-selected-dates").textContent).toContain("Pick on the calendar");
    // 'Request for' and the store picker stay in the form column
    const form = layout.children[0] as HTMLElement;
    expect(form.contains(screen.getByTestId("paid-admin-override"))).toBe(true);
    expect(form.contains(cal)).toBe(false);
  });

  it("calendar shows exactly one month (bounded), for single day and multiple days", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    expect(within(screen.getByTestId("paid-date-picker")).getAllByRole("grid")).toHaveLength(1);
    const scope = selectWithOption("multi_day");
    fireEvent.change(scope, { target: { value: "multi_day" } });
    expect(within(screen.getByTestId("paid-date-picker")).getAllByRole("grid")).toHaveLength(1);
  });
});
