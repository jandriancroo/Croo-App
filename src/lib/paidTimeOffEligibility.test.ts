import { describe, expect, it } from "vitest";
import { addDaysIso, paidEligibilityErrorMessage, ineligibleDays, isPaidDateSelectable, isPaidTimeOffType, paidConfirmText, paidRequestDays, storesEligibleForAll, type EligibleStore } from "./paidTimeOffEligibility";

const S = (id: string, dates: string[]): EligibleStore => ({ locationId: id, locationName: id.toUpperCase(), dates: new Set(dates) });

describe("paid time off eligibility helpers (RC-166)", () => {
  it("days, all-days stores, ineligible days (a request spanning two pay periods is checked per day)", () => {
    const days = paidRequestDays("2026-12-12", "2026-12-15");
    expect(days).toEqual(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    const a = S("a", days), b = S("b", ["2026-12-12", "2026-12-13"]);
    expect(storesEligibleForAll([a, b], days).map((s) => s.locationId)).toEqual(["a"]);
    expect(ineligibleDays(b, days)).toEqual(["2026-12-14", "2026-12-15"]);
    expect(ineligibleDays(null, days)).toEqual(days);
  });
  it("selectable = eligible at that store and not in the future", () => {
    const a = S("a", ["2026-12-10", "2026-12-20"]);
    expect(isPaidDateSelectable("2026-12-10", a, "2026-12-15")).toBe(true);
    expect(isPaidDateSelectable("2026-12-11", a, "2026-12-15")).toBe(false);
    expect(isPaidDateSelectable("2026-12-20", a, "2026-12-15")).toBe(false);
    expect(isPaidDateSelectable("2026-12-10", null, "2026-12-15")).toBe(false);
  });
  it("shows the database's eligibility message (0165), nothing else", () => {
    const msg = "Not eligible for paid time off at Sewell on Dec 15, 2026: no published shift for this person at that store in the same pay period.";
    expect(paidEligibilityErrorMessage({ code: "23514", message: msg })).toBe(msg);
    expect(paidEligibilityErrorMessage({ code: "42501", message: "Only an org admin can override paid time off eligibility" })).toMatch(/org admin/);
    expect(paidEligibilityErrorMessage({ code: "23505", message: "A time-off request already exists for this date range" })).toBeNull();
    expect(paidEligibilityErrorMessage(null)).toBeNull();
  });
  it("misc", () => {
    expect(addDaysIso("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDaysIso("2026-01-01", -366)).toBe("2024-12-31");
    expect(isPaidTimeOffType("paid")).toBe(true);
    expect(isPaidTimeOffType("sick")).toBe(true);
    expect(isPaidTimeOffType("unpaid")).toBe(false);
    expect(paidConfirmText("Sewell")).toBe("You're requesting paid time off from Sewell. Approve submitting this request to this location?");
  });
});
