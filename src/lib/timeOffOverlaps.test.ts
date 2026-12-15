import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => { throw new Error("fallback not expected"); },
  },
}));

import { findTimeOffOverlaps, overlapLines, type OverlapHit } from "./timeOffOverlaps";

beforeEach(() => h.rpc.mockReset());

describe("time-off overlap warning (RC-166)", () => {
  it("lines: one per shift, time off grouped with its days", () => {
    const hits: OverlapHit[] = [
      { kind: "shift", locationName: "Sewell", date: "2026-12-09", startTime: "10:00:00", endTime: "16:30:00", requestType: null, status: "published" },
      { kind: "shift", locationName: "Mullica Hill", date: "2026-12-10", startTime: "09:00", endTime: "17:00", requestType: null, status: "draft" },
      { kind: "time_off", locationName: "Sewell", date: "2026-12-10", startTime: null, endTime: null, requestType: "unpaid", status: "approved" },
      { kind: "time_off", locationName: "Sewell", date: "2026-12-11", startTime: null, endTime: null, requestType: "unpaid", status: "approved" },
      { kind: "time_off", locationName: null, date: "2026-12-09", startTime: null, endTime: null, requestType: "unpaid", status: "pending" },
    ];
    expect(overlapLines(hits)).toEqual([
      "Shift at Sewell: Dec 9, 10 AM–4:30 PM",
      "Shift at Mullica Hill (draft): Dec 10, 9 AM–5 PM",
      "Unpaid time off (approved) at Sewell: Dec 10, Dec 11",
      "Unpaid time off (pending): Dec 9",
    ]);
    expect(overlapLines(hits, 2)).toHaveLength(3);
  });
  it("reads 0166 and maps rows", async () => {
    h.rpc.mockResolvedValue({ data: [{ kind: "shift", location_name: "Sewell", overlap_date: "2026-12-09", start_time: "10:00:00", end_time: "16:00:00", status: "published" }], error: null });
    const r = await findTimeOffOverlaps({ id: "r1" }, { id: "mh", name: "Mullica Hill" });
    expect(h.rpc).toHaveBeenCalledWith("time_off_request_overlaps", { _request_id: "r1" });
    expect(r).toEqual([{ kind: "shift", locationName: "Sewell", date: "2026-12-09", startTime: "10:00:00", endTime: "16:00:00", requestType: null, status: "published" }]);
  });
  it("fails soft: other errors and fallback failures mean no warning", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "nope" } });
    expect(await findTimeOffOverlaps({ id: "r1" }, null)).toEqual([]);
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    expect(await findTimeOffOverlaps({ id: "r1" }, null)).toEqual([]); // fallback throws -> []
    expect(await findTimeOffOverlaps({ id: null }, null)).toEqual([]);
  });
});
