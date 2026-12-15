import { renderHook, waitFor, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// RC-166: employee "My Requests" reads their requests from every store (no location_id filter) and can filter by store.
const h = vi.hoisted(() => ({ calls: [] as { table: string; ops: [string, unknown[]][] }[] }));
const today = new Date();
const future = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n).toISOString().slice(0, 10);
const ROWS = [
  { id: "a", user_id: "u1", location_id: "mh", request_type: "paid", status: "pending", start_date: future(7), end_date: null, created_at: new Date().toISOString(), time_scope: "full_day", hours_requested: 8 },
  { id: "b", user_id: "u1", location_id: "sw", request_type: "paid", status: "pending", start_date: future(8), end_date: null, created_at: new Date().toISOString(), time_scope: "full_day", hours_requested: 8 },
  { id: "c", user_id: "u1", location_id: "sw", request_type: "unpaid", status: "pending", start_date: future(9), end_date: null, created_at: new Date().toISOString(), time_scope: "full_day", hours_requested: 0 },
];

function builder(table: string) {
  const rec = { table, ops: [] as [string, unknown[]][] };
  h.calls.push(rec);
  const b: any = {};
  for (const op of ["select", "eq", "neq", "in", "gte", "lte", "order"]) {
    b[op] = (...args: unknown[]) => { rec.ops.push([op, args]); return b; };
  }
  b.then = (res: (v: unknown) => void) => res({ data: rec.ops.some(([o, a]) => o === "eq" && a[0] === "request_type") ? [] : ROWS, error: null });
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => builder(t), rpc: async () => ({ data: null, error: { code: "PGRST202" } }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
const LOC = { currentLocation: { id: "mh", name: "Mullica Hill" }, locations: [{ id: "mh", name: "Mullica Hill" }, { id: "sw", name: "Sewell" }] };
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => LOC }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ canApproveRequests: false, loading: false }) }));
vi.mock("@/hooks/useLocationTimezone", () => ({ useLocationTimezone: () => ({ timezone: "America/Los_Angeles" }) }));
vi.mock("@/hooks/useRolePermissions", () => ({ useRolePermissions: () => ({ canViewSickTime: true }) }));
vi.mock("@/lib/availabilityReviewChain", () => ({
  useAvailabilityReviewPermissions: () => ({}), canReviewRequest: () => false, reviewHint: () => null, reviewChainErrorMessage: () => null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useAvailabilityData } from "./useAvailabilityData";

describe("useAvailabilityData: employee My Requests across stores (RC-166)", () => {
  it("no store filter on the query; location filter defaults to All; paid labels name the store, unpaid none", async () => {
    const { result } = renderHook(() => useAvailabilityData());
    await waitFor(() => expect(result.current.requests).toHaveLength(3));
    const listCall = h.calls.find((c) => c.table === "availability_requests" && c.ops.some(([o, a]) => o === "eq" && a[0] === "user_id") && !c.ops.some(([o, a]) => o === "eq" && a[0] === "request_type"))!;
    expect(listCall.ops.some(([o, a]) => o === "eq" && a[0] === "location_id")).toBe(false);
    expect(result.current.myLocationFilter).toBe("all");
    expect(result.current.filteredRequests.map((r) => r.id).sort()).toEqual(["a", "b", "c"]);
    expect(result.current.myLocationOptions.map((l) => l.name)).toEqual(["Mullica Hill", "Sewell"]);
    expect(result.current.storeLabelFor(ROWS[1] as any)).toBe("Paid time off at Sewell");
    expect(result.current.storeLabelFor(ROWS[2] as any)).toBeNull();
    act(() => result.current.setMyLocationFilter("mh"));
    expect(result.current.filteredRequests.map((r) => r.id).sort()).toEqual(["a", "c"]);
  });
});
