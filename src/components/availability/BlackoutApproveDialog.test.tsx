import React, { useState } from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ hits: [] as any[] }));
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "mh", name: "Mullica Hill" } }) }));
vi.mock("@/lib/timeOffBlackouts", async (orig) => ({
  ...(await orig<typeof import("@/lib/timeOffBlackouts")>()),
  findBlackoutConflicts: async () => h.hits,
}));

import { useBlackoutApprovalGuard } from "./BlackoutApproveDialog";

function Harness() {
  const { confirmApprove, blackoutDialog } = useBlackoutApprovalGuard();
  const [result, setResult] = useState("none");
  return (
    <>
      <button onClick={async () => setResult(String(await confirmApprove({ id: "r1", start_date: "2026-12-24" })))}>approve</button>
      <div data-testid="result">{result}</div>
      {blackoutDialog}
    </>
  );
}

afterEach(cleanup);

describe("Availability page blackout guard (RC-147)", () => {
  it("no blackout: approves straight away", async () => {
    h.hits = [];
    render(<Harness />);
    fireEvent.click(screen.getByText("approve"));
    await waitFor(() => expect(screen.getByTestId("result").textContent).toBe("true"));
  });
  it("blackout: names the stores and waits for 'Approve anyway'", async () => {
    h.hits = [{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-24"] }, { locationId: "mh", locationName: "Mullica Hill", dates: ["2026-12-24"] }];
    render(<Harness />);
    fireEvent.click(screen.getByText("approve"));
    expect(await screen.findByText("Sewell: Dec 24")).toBeTruthy();
    expect(screen.getByText("Mullica Hill: Dec 24")).toBeTruthy();
    expect(screen.getByTestId("result").textContent).toBe("none");
    fireEvent.click(screen.getByRole("button", { name: "Approve anyway" }));
    await waitFor(() => expect(screen.getByTestId("result").textContent).toBe("true"));
  });
  it("blackout: Cancel does not approve", async () => {
    h.hits = [{ locationId: "sw", locationName: "Sewell", dates: ["2026-12-24"] }];
    render(<Harness />);
    fireEvent.click(screen.getByText("approve"));
    await screen.findByText("Sewell: Dec 24");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByTestId("result").textContent).toBe("false"));
  });
});
