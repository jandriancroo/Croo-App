import { describe, expect, it } from "vitest";
import { ALL_LOCATIONS, filterMyRequestsByLocation, myRequestLocationOptions, myRequestStoreLabel } from "./myTimeOffRequests";

const reqs = [
  { id: "1", request_type: "paid", location_id: "mh" },
  { id: "2", request_type: "paid", location_id: "sw" },
  { id: "3", request_type: "unpaid", location_id: "sw" },
  { id: "4", request_type: "sick", location_id: "gt" },
];
const mine = [{ id: "mh", name: "Mullica Hill" }, { id: "sw", name: "Sewell" }];

describe("My Requests across stores (RC-166)", () => {
  it("All shows everything; a store shows its paid requests plus every unpaid one", () => {
    expect(filterMyRequestsByLocation(reqs, ALL_LOCATIONS).map((r) => r.id)).toEqual(["1", "2", "3", "4"]);
    expect(filterMyRequestsByLocation(reqs, "mh").map((r) => r.id)).toEqual(["1", "3"]);
    expect(filterMyRequestsByLocation(reqs, "sw").map((r) => r.id)).toEqual(["2", "3"]);
  });
  it("paid requests name their store; unpaid never gets a store label", () => {
    expect(myRequestStoreLabel(reqs[0], { myLocations: mine })).toBe("Paid time off at Mullica Hill");
    expect(myRequestStoreLabel(reqs[3], { serverName: "Georgetown" })).toBe("Paid time off at Georgetown");
    expect(myRequestStoreLabel(reqs[3], {})).toBe("Paid time off at another store");
    expect(myRequestStoreLabel(reqs[2], { myLocations: mine })).toBeNull();
  });
  it("filter options = my stores + stores my paid requests point at", () => {
    expect(myRequestLocationOptions(reqs, mine, { gt: "Georgetown" })).toEqual([
      { id: "gt", name: "Georgetown" }, { id: "mh", name: "Mullica Hill" }, { id: "sw", name: "Sewell" },
    ]);
  });
});
