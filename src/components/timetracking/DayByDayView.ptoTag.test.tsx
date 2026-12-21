import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./TheoDayLine", () => ({ TheoDayLine: () => null, useTheoDayInsights: () => ({ data: undefined }) }));

import { DayByDayView } from "./DayByDayView";

// RC-166: the PTO tag follows the approved PAID request at this store, not any time-off shift.
const day = "2026-12-08";
const punch = (id: string, user: string) => ({ id, user_id: user, punch_type: "clock_in", punch_time: day + "T17:00:00Z", location_id: "mh" });
const card = (id: string, name: string, ptoDays: string[]) => ({
  profile: { id, full_name: name },
  punches: [punch("p-" + id, id)],
  punchesByDay: { [day]: [punch("p-" + id, id)] },
  shiftsByDate: new Map([[day, { start_time: "09:00", end_time: "17:00", is_time_off: true, is_phantom: false, all: [] }]]),
  ptoTagDates: new Set(ptoDays),
});

afterEach(cleanup);

describe("Time Tracking day rows: PTO tag (RC-166)", () => {
  const renderWith = (cards: any[]) =>
    render(
      <DayByDayView
        filteredCards={cards}
        timezone="America/Los_Angeles"
        includeApproved
        onApproveDay={() => {}}
        onUnapproveDay={() => {}}
        onEditShift={() => {}}
        dayHours={() => 8}
        sortPunches={(p) => p}
        currentLocationId="mh"
        approvingPunchIds={new Set()}
        getDayFlags={() => ({ hasAutoClockOut: false, hasBreakViolation: false, hasOpenShift: false, hasAnyFlag: false, flags: [] })}
      />,
    );
  it("time-off shift but no approved paid request at this store (unpaid, or paid at another store): no PTO tag", () => {
    renderWith([card("u1", "Unpaid Person", [])]);
    expect(document.body.textContent).toContain("Unpaid Person");
    expect(screen.queryAllByText("PTO")).toHaveLength(0);
  });
  it("approved paid request at this store on that day: PTO tag", () => {
    renderWith([card("u2", "Paid Person", [day])]);
    expect(screen.queryAllByText("PTO").length).toBeGreaterThan(0);
  });
});
