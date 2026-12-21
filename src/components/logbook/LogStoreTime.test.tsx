// Viewer in Pacific, store in Central: log times must show store (Central) time.
process.env.TZ = "America/Los_Angeles";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { format } from "date-fns";
import { DrawerCountEntry } from "./DrawerCountEntry";
import { SafeCountEntry } from "./SafeCountEntry";
import { formatInStoreTimezone, formatInViewerTimezone, getViewerTimezone } from "@/utils/timezoneUtils";
import type { DrawerCountData } from "./DrawerCountForm";

afterEach(() => cleanup());

const STORE_TZ = "America/Chicago";
// Audrey Paine's closing count: 8:04 PM Central = 6:04 PM Pacific
const createdAt = "2026-12-15T02:04:00Z";

const drawer: DrawerCountData = {
  counts: { Penny: 0, Nickel: 0, Dime: 0, Quarter: 0, "$1 Bill": 5, "$5 Bill": 0, "$10 Bill": 0, "$20 Bill": 10, "$50 Bill": 0, "$100 Bill": 0 },
  expectedDeposit: 5,
  totalDrawer: 205,
  actualDeposit: 5,
  variance: 0,
  removalSuggestions: [],
} as DrawerCountData;

describe("timezone helpers", () => {
  it("test env really is a Pacific viewer", () => {
    expect(getViewerTimezone()).toBe("America/Los_Angeles");
    expect(format(new Date(createdAt), "h:mm a")).toBe("6:04 PM");
  });

  it("formatInStoreTimezone uses the store zone", () => {
    expect(formatInStoreTimezone(createdAt, "h:mm a", STORE_TZ)).toBe("8:04 PM");
    expect(formatInStoreTimezone(createdAt, "MMM d, yyyy", STORE_TZ)).toBe("Dec 14, 2026");
  });

  it("falls back to the viewer zone when the store zone is missing or invalid", () => {
    expect(formatInStoreTimezone(createdAt, "h:mm a", null)).toBe("6:04 PM");
    expect(formatInStoreTimezone(createdAt, "h:mm a", undefined)).toBe("6:04 PM");
    expect(formatInStoreTimezone(createdAt, "h:mm a", "Not/AZone")).toBe("6:04 PM");
  });

  it("formatInViewerTimezone matches plain device formatting", () => {
    expect(formatInViewerTimezone(createdAt, "h:mm a")).toBe("6:04 PM");
  });
});

describe("Logbook cards show store time", () => {
  it("drawer count card shows 8:04 PM Central, not 6:04 PM Pacific", () => {
    render(<DrawerCountEntry data={drawer} createdAt={createdAt} timezone={STORE_TZ} mode="inline" />);
    expect(screen.getByText(/Entered at 8:04 PM on Dec 14, 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/6:04 PM/)).not.toBeInTheDocument();
  });

  it("drawer count card without a store zone keeps the old viewer-time behavior", () => {
    render(<DrawerCountEntry data={drawer} createdAt={createdAt} mode="inline" />);
    expect(screen.getByText(/Entered at 6:04 PM/)).toBeInTheDocument();
  });

  it("safe count card shows store time", () => {
    const safe = { counts: {}, total: 300, shift: "PM" } as any;
    render(<SafeCountEntry data={safe} createdAt={createdAt} timezone={STORE_TZ} mode="inline" />);
    expect(screen.getByText(/Entered at 8:04 PM/)).toBeInTheDocument();
  });
});
