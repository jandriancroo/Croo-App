// Viewer in Pacific, store in Central: punch clock card must show store time (display only).
process.env.TZ = "America/Los_Angeles";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const punches = [
  { id: "p1", user_id: "u1", punch_type: "clock_in", punch_time: "2026-12-15T14:00:00Z", notes: null }, // 8:00 AM CT / 6:00 AM PT
  { id: "p2", user_id: "u1", punch_type: "break_start", punch_time: "2026-12-15T18:00:00Z", notes: "30 min unpaid meal break" }, // 12:00 PM CT
  { id: "p3", user_id: "u1", punch_type: "break_end", punch_time: "2026-12-15T18:30:00Z", notes: null }, // 12:30 PM CT
];

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "or", "gte", "lte", "lt", "order", "in", "is", "limit"]) chain[k] = () => chain;
  chain.single = async () => ({ data: null });
  chain.maybeSingle = async () => ({ data: null });
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: punches, error: null });
  return { supabase: { from: () => chain, auth: { getUser: async () => ({ data: { user: null } }) } } };
});

// 2026-12-15 20:00Z = Tuesday 2:00 PM CT, 12:00 PM PT
const FIXED_NOW = new Date("2026-12-15T20:00:00Z");
vi.mock("@/hooks/useClock", () => ({ useClock: () => FIXED_NOW }));

import { ShiftSummaryCard } from "./ShiftSummaryCard";

afterEach(() => cleanup());

const baseProps = {
  user: { id: "u1", full_name: "Erica Campbell" },
  locationId: "store-1",
  timezone: "America/Chicago",
  onClockIn: () => {},
  onBreak: () => {},
  onClockOut: () => {},
  onEndBreak: () => {},
  onBack: () => {},
  canClockIn: false,
  isClockedIn: true,
  isOnBreak: false,
  isDayMode: true,
  lastPunch: { id: "p3", punch_type: "break_end", punch_time: "2026-12-15T18:30:00Z" },
};

describe("ShiftSummaryCard store time (display only)", () => {
  it("shows Started at in store (Central) time, not viewer (Pacific) time", async () => {
    render(<ShiftSummaryCard {...baseProps} />);
    await waitFor(() => expect(screen.getByText(/Started at 8:00 AM/)).toBeInTheDocument());
    expect(screen.queryByText(/Started at 6:00 AM/)).not.toBeInTheDocument();
  });

  it("shows break start and end in store time", async () => {
    render(<ShiftSummaryCard {...baseProps} />);
    await waitFor(() => expect(screen.getByText(/12:00 PM/)).toBeInTheDocument());
    expect(screen.getByText(/- 12:30 PM/)).toBeInTheDocument();
    expect(screen.queryByText(/10:00 AM/)).not.toBeInTheDocument();
  });
});
