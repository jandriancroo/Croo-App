import { describe, expect, it } from "vitest";
import { buildPtoTagDates, showPtoTag, type PtoTagRequest } from "./ptoTag";

const R = (o: Partial<PtoTagRequest>): PtoTagRequest => ({ user_id: "u1", location_id: "mh", status: "approved", request_type: "paid", start_date: "2026-12-08", end_date: null, ...o });

describe("PTO tag only at the approved paid request's store (RC-166)", () => {
  it("approved paid at this store, per day, clipped to the period", () => {
    const m = buildPtoTagDates([R({ start_date: "2026-12-05", end_date: "2026-12-08" })], "mh", "2026-12-07", "2026-12-20");
    expect(Array.from(m.get("u1")!)).toEqual(["2026-12-07", "2026-12-08"]);
  });
  it("no tag for other stores, unpaid, pending/denied/withdrawn; sick/vacation count as paid", () => {
    const m = buildPtoTagDates([
      R({ location_id: "sw" }),
      R({ request_type: "unpaid", start_date: "2026-12-09" }),
      R({ status: "pending", start_date: "2026-12-10" }),
      R({ status: "denied", start_date: "2026-12-11" }),
      R({ status: "withdrawn", start_date: "2026-12-12" }),
      R({ request_type: "sick", start_date: "2026-12-13", user_id: "u2" }),
    ], "mh", "2026-12-07", "2026-12-20");
    expect(m.get("u1")).toBeUndefined();
    expect(Array.from(m.get("u2")!)).toEqual(["2026-12-13"]);
    expect(buildPtoTagDates([R({})], null, "2026-12-07", "2026-12-20").size).toBe(0);
  });
  it("showPtoTag reads the card's dates", () => {
    expect(showPtoTag({ ptoTagDates: new Set(["2026-12-08"]) }, "2026-12-08")).toBe(true);
    expect(showPtoTag({ ptoTagDates: new Set(["2026-12-08"]) }, "2026-12-09")).toBe(false);
    expect(showPtoTag({}, "2026-12-08")).toBe(false);
    expect(showPtoTag(null, "2026-12-08")).toBe(false);
  });
});
