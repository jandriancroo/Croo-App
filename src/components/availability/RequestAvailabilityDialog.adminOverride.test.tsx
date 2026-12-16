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

describe("Request Time Off: org admin override (RC-166 item 8)", () => {
  it.each([["manager"], ["admin"], ["scheduling_manager"], ["brand_admin"]])("%s does not get the override controls", async (role) => {
    h.role = { role, isSuperAdmin: false };
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    expect(screen.queryByTestId("paid-admin-override")).toBeNull();
  });

  it("override on: any of their stores and days; reason required; saves through the logged function, not a plain insert", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    expect(screen.getByTestId("paid-location-readonly").textContent).toBe("Sewell"); // only qualifying store before override
    fireEvent.click(screen.getByTestId("paid-override-toggle"));
    const sel = await waitFor(() => selectWithOption("sw"));
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(["Mullica Hill", "Sewell"]);
    fireEvent.change(sel, { target: { value: "mh" } }); // no qualifying days there
    const t = dayButton(now.getDate());
    expect(t.hasAttribute("disabled")).toBe(false);
    fireEvent.click(t);
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    expect(h.toastError).toHaveBeenCalledWith("Enter a reason. It's saved in the override log.");
    expect(screen.queryByTestId("paid-store-confirm")).toBeNull();
    fireEvent.change(screen.getByTestId("paid-override-reason"), { target: { value: "Covered a shift that never got published" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    expect(confirm.textContent).toContain("You're requesting paid time off from Mullica Hill.");
    expect(within(confirm).getByTestId("paid-confirm-override").textContent).toContain("doesn't qualify at Mullica Hill");
    expect(within(confirm).getByTestId("paid-confirm-override").textContent).toContain("Reason (logged): Covered a shift that never got published");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(submitCalls()).toHaveLength(1));
    expect(submitCalls()[0][1]).toMatchObject({ _user_id: "u1", _location_id: "mh", _start_date: todayIso, _end_date: todayIso, _reason: "Covered a shift that never got published", _time_scope: "full_day" });
    expect(h.insert).not.toHaveBeenCalled();
  });

  it("override on but every day qualifies (own request): plain insert, no reason needed", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    fireEvent.click(screen.getByTestId("paid-override-toggle"));
    const sel = await waitFor(() => selectWithOption("sw"));
    fireEvent.change(sel, { target: { value: "sw" } });
    fireEvent.click(dayButton(now.getDate()));
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    fireEvent.click(within(await screen.findByTestId("paid-store-confirm")).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.insert).toHaveBeenCalledTimes(1));
    expect(h.insert.mock.calls[0][1]).toMatchObject({ location_id: "sw", request_type: "paid" });
    expect(submitCalls()).toHaveLength(0);
  });

  it("on behalf of someone: eligibility is theirs; reason required; logged function with their user id", async () => {
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={() => {}} />);
    await choosePaid();
    const who = await waitFor(() => selectWithOption("u2"));
    expect(Array.from(who.options).map((o) => o.textContent)).toEqual(["Me", "Bo Smith"]); // signed-in admin not listed twice
    fireEvent.change(who, { target: { value: "u2" } });
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("paid_time_off_eligible_dates", expect.objectContaining({ _user_id: "u2" })));
    await waitFor(() => expect(screen.getByTestId("paid-location-readonly").textContent).toBe("Georgetown"));
    fireEvent.click(dayButton(now.getDate()));
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    expect(h.toastError).toHaveBeenCalledWith("Enter a reason. It's saved in the override log.");
    fireEvent.change(screen.getByTestId("paid-override-reason"), { target: { value: "Bo is out sick, called the store" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    const confirm = await screen.findByTestId("paid-store-confirm");
    expect(within(confirm).getByTestId("paid-confirm-override").textContent).toContain("For: Bo Smith");
    fireEvent.click(within(confirm).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(submitCalls()).toHaveLength(1));
    expect(submitCalls()[0][1]).toMatchObject({ _user_id: "u2", _location_id: "gt", _reason: "Bo is out sick, called the store" });
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.toastSuccess).toHaveBeenCalledWith("Paid time off request created for Bo Smith (logged)");
  });

  it("super admin gets it too; database update not applied → clear message, nothing saved", async () => {
    h.role = { role: "super_admin", isSuperAdmin: true };
    h.submitError = { code: "PGRST202", message: "Could not find the function public.submit_paid_time_off_override" };
    const onSuccess = vi.fn();
    render(<RequestAvailabilityDialog open onOpenChange={() => {}} onSuccess={onSuccess} />);
    await choosePaid();
    fireEvent.click(screen.getByTestId("paid-override-toggle"));
    fireEvent.change(await waitFor(() => selectWithOption("sw")), { target: { value: "mh" } });
    fireEvent.click(dayButton(now.getDate()));
    fireEvent.change(screen.getByTestId("paid-override-reason"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
    fireEvent.click(within(await screen.findByTestId("paid-store-confirm")).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith("Override isn't available yet: the database update for it (0165) hasn't been applied. Nothing was saved."));
    expect(h.insert).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
