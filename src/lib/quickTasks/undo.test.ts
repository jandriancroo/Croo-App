import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { undoDashQuickTask, canUndoRegularTask } from "./undo";

describe("undoDashQuickTask", () => {
  beforeEach(() => rpc.mockReset());
  it("true only when the database says a row changed", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await undoDashQuickTask("event", "e1")).toBe(true);
    expect(rpc).toHaveBeenCalledWith("undo_dash_quick_task", { _kind: "event", _id: "e1" });
  });
  it("false when nothing changed", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await undoDashQuickTask("task", "t1")).toBe(false);
  });
  it("false on error or missing function", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "nope" } });
    expect(await undoDashQuickTask("catering", "c1")).toBe(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
});

describe("canUndoRegularTask", () => {
  it("plain quick tasks yes; signatures, schedule approvals, audits, alarms no", () => {
    expect(canUndoRegularTask({ task_style: "standard" })).toBe(true);
    expect(canUndoRegularTask({ write_up_id: "w" })).toBe(false);
    expect(canUndoRegularTask({ schedule_id: "s" })).toBe(false);
    expect(canUndoRegularTask({ audit_id: "a" })).toBe(false);
    expect(canUndoRegularTask({ task_style: "alarm" })).toBe(false);
  });
});
