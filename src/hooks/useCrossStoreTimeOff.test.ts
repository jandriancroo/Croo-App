import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ calls: [] as any[], result: { data: [] as any[] | null, error: null as any } }));

function chain() {
  const c: any = {};
  for (const m of ["select", "in", "neq", "eq", "lte", "or"]) {
    c[m] = (...a: unknown[]) => { h.calls.push([m, ...a]); return c; };
  }
  c.then = (resolve: (v: unknown) => void) => resolve(h.result);
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => chain() } }));

import { fetchCrossStoreTimeOff } from "./useCrossStoreTimeOff";

beforeEach(() => { h.calls = []; h.result = { data: [], error: null }; });

describe("fetchCrossStoreTimeOff (RC-147)", () => {
  it("asks for this store's people's unpaid pending/approved requests from OTHER stores in the week", async () => {
    h.result = { data: [{ id: "x1", location_id: "sw" }], error: null };
    const rows = await fetchCrossStoreTimeOff("mh", ["u1", "u2"], "2026-12-21", "2026-12-27");
    expect(rows).toEqual([{ id: "x1", location_id: "sw" }]);
    expect(h.calls).toEqual(expect.arrayContaining([
      ["in", "user_id", ["u1", "u2"]],
      ["neq", "location_id", "mh"],
      ["eq", "request_type", "unpaid"],
      ["in", "status", ["pending", "approved"]],
      ["lte", "start_date", "2026-12-27"],
    ]));
  });
  it("fails soft to an empty list on an error", async () => {
    h.result = { data: null, error: { message: "permission denied" } };
    expect(await fetchCrossStoreTimeOff("mh", ["u1"], "2026-12-21", "2026-12-27")).toEqual([]);
  });
});
