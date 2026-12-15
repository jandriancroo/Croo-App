import { describe, expect, it } from "vitest";
import { otherOnlyBadgeText, pickerBadge, thisStoreBadgeText } from "./pickerBadge";

// Real data, week of Dec 21 2026: Aidan Campbell has 2 shifts / 16 hrs at Mullica Hill and 2 shifts / 16 hrs at Sewell.
const sewell16 = [{ name: "Sewell", hours: 16, pending: true }];

describe("pickerBadge (RC-165)", () => {
  it("Aidan: shifts at this store and at Sewell -> both, chevron, this store's numbers", () => {
    const b = pickerBadge(2, 16, sewell16);
    expect(b.state).toBe("both");
    expect(b.showChevron).toBe(true);
    expect(thisStoreBadgeText(b.thisCount, b.thisHours)).toBe("2 shifts · 16 hrs");
    expect(b.otherHours).toBe(16);
  });

  it("single store: shifts here only -> thisStore, no chevron", () => {
    const b = pickerBadge(1, 7.75, []);
    expect(b.state).toBe("thisStore");
    expect(b.showChevron).toBe(false);
    expect(thisStoreBadgeText(b.thisCount, b.thisHours)).toBe("1 shift · 7.8 hrs");
  });

  it("other only, one other store: names the store", () => {
    const b = pickerBadge(0, 0, [{ name: "Sewell", hours: 7.5, pending: false }]);
    expect(b.state).toBe("otherOnly");
    expect(b.showChevron).toBe(true);
    expect(otherOnlyBadgeText(b.otherStores)).toBe("at Sewell · 7.5 hrs");
  });

  it("other only, 2+ other stores: store with most hours plus +N, total hours", () => {
    const b = pickerBadge(0, 0, [
      { name: "Mullica Hill", hours: 6, pending: false },
      { name: "Sewell", hours: 7.5, pending: true },
    ]);
    expect(b.state).toBe("otherOnly");
    expect(otherOnlyBadgeText(b.otherStores)).toBe("at Sewell +1 · 13.5 hrs");
    const c = pickerBadge(0, 0, [
      { name: "A Store", hours: 4, pending: false },
      { name: "B Store", hours: 4, pending: false },
      { name: "C Store", hours: 9, pending: false },
    ]);
    expect(otherOnlyBadgeText(c.otherStores)).toBe("at C Store +2 · 17 hrs");
  });

  it("no shifts anywhere -> none, no chevron", () => {
    const b = pickerBadge(0, 0, []);
    expect(b.state).toBe("none");
    expect(b.showChevron).toBe(false);
  });
});
