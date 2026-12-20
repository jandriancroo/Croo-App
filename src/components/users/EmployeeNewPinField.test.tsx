import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmployeeNewPinField } from "./EmployeeNewPinField";

const rpc = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("sonner", () => ({ toast }));
const meta = { pin_pending: "test-hash", pin_pending_plaintext: null, pin_pending_set_at: null };
let client: QueryClient;
const mount = (canManage = true) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><EmployeeNewPinField userId="target" fullName="Tara Target" canManage={canManage} /></QueryClientProvider>);
};
const load = async (canManage = true) => {
  const view = mount(canManage);
  await screen.findByText("••••••");
  return view;
};
const edit = async () => {
  await load();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox", { name: "New 6-digit PIN" }), { target: { value: "824619" } });
};
beforeEach(() => {
  rpc.mockReset(); toast.success.mockReset(); toast.error.mockReset();
  rpc.mockImplementation(async (name: string) => name === "get_punch_pin_for_user"
    ? { data: [meta], error: null }
    : { data: { success: true, status: "revealed", pin: "824619" }, error: null });
});
afterEach(() => { cleanup(); client?.clear(); vi.useRealTimers(); });

describe("six-digit PIN field", () => {
  it("shows dots by default without revealing", async () => {
    await load();
    expect(screen.queryByText("824619")).toBeNull();
    expect(rpc).not.toHaveBeenCalledWith("admin_reveal_six_digit_pin", expect.anything());
  });
  it("calls the reveal RPC every time and never caches its PIN", async () => {
    await load();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await screen.findByText("824619");
    expect(rpc).toHaveBeenCalledWith("admin_reveal_six_digit_pin", { _target: "target" });
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(JSON.stringify(client.getQueryData(["employee-new-pin", "target"]))).not.toContain("824619");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("824619")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await screen.findByText("824619");
    expect(rpc.mock.calls.filter(([name]) => name === "admin_reveal_six_digit_pin")).toHaveLength(2);
  });
  it("shows not_viewable and no copy button", async () => {
    rpc.mockImplementation(async (name: string) => ({ data: name === "get_punch_pin_for_user" ? [meta] : { success: true, status: "not_viewable" }, error: null }));
    await load(); fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await screen.findByText("Not viewable — set a new PIN to view");
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
  it("hides admin eye and Edit when canManage is false", async () => {
    await load(false);
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
  it("retains self reveal using only the self readable copy", async () => {
    rpc.mockResolvedValue({ data: [{ ...meta, pin_pending_plaintext: "824619" }], error: null });
    await load(false); fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(screen.getByText("824619")).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
  it("Generate fills the numeric input without saving", async () => {
    await edit(); fireEvent.change(screen.getByRole("textbox", { name: "New 6-digit PIN" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_generate_six_digit_pin", { _target: "target" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "New 6-digit PIN" })).toHaveValue("824619"));
    expect(rpc.mock.calls.some(([name]) => name === "admin_save_six_digit_pin")).toBe(false);
  });
  it("accepts digits only, six digits maximum, and does not validate uniqueness locally", async () => {
    await edit(); const input = screen.getByRole("textbox", { name: "New 6-digit PIN" });
    fireEvent.change(input, { target: { value: "a12345b67" } });
    expect(input).toHaveValue("123456");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    fireEvent.change(input, { target: { value: "123" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
  it("requires the full five seconds before saving, then invalidates metadata", async () => {
    await edit(); vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("This replaces Tara Target's 6-digit punch PIN. Their old PIN stops working at the punch clock.")).toBeTruthy();
    const blocked = screen.getByRole("button", { name: "Save in 5s…" });
    expect(blocked).toBeDisabled(); fireEvent.click(blocked);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.getByRole("button", { name: "Save in 1s…" })).toBeDisabled();
    expect(rpc.mock.calls.some(([name]) => name === "admin_save_six_digit_pin")).toBe(false);
    act(() => { vi.advanceTimersByTime(1000); });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save new 6-digit PIN" })); });
    expect(rpc).toHaveBeenCalledWith("admin_save_six_digit_pin", { _target: "target", _pin: "824619" });
    expect(toast.success).toHaveBeenCalledWith("6-digit PIN saved");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["employee-new-pin", "target"] });
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("keeps input and shows the server error after failed save", async () => {
    await edit();
    rpc.mockImplementation(async () => ({ data: { success: false, error: "That PIN is already in use. Pick or generate a different one." }, error: null }));
    vi.useFakeTimers(); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    act(() => { vi.advanceTimersByTime(5000); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save new 6-digit PIN" })); });
    expect(toast.error).toHaveBeenCalledWith("That PIN is already in use. Pick or generate a different one.");
    expect(screen.getByRole("textbox", { name: "New 6-digit PIN", hidden: true })).toHaveValue("824619");
  });
  it("canceling the confirm never saves and retains edits", async () => {
    await edit(); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("textbox", { name: "New 6-digit PIN" })).toHaveValue("824619");
    expect(rpc.mock.calls.some(([name]) => name === "admin_save_six_digit_pin")).toBe(false);
  });
  it("shows the reveal error without exposing a PIN", async () => {
    await load();
    rpc.mockResolvedValue({ data: { success: false, error: "Not authorized" }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not authorized"));
    expect(screen.getByText("••••••")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
  it("disables generate and save while generation is outstanding", async () => {
    await edit();
    let finish!: (value: unknown) => void;
    rpc.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(screen.getByRole("button", { name: "Generate" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save", })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "New 6-digit PIN" })).toBeDisabled();
    await act(async () => { finish({ data: { success: true, pin: "935728" }, error: null }); });
    expect(screen.getByRole("textbox", { name: "New 6-digit PIN" })).toHaveValue("935728");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
  it("clears an already revealed PIN on close and leaves dots on reopen", async () => {
    const view = await load();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await screen.findByText("824619");
    view.rerender(<QueryClientProvider client={client}><EmployeeNewPinField userId="target" canManage open={false} /></QueryClientProvider>);
    expect(screen.queryByText("824619")).toBeNull();
    view.rerender(<QueryClientProvider client={client}><EmployeeNewPinField userId="target" canManage open /></QueryClientProvider>);
    expect(screen.getByText("••••••")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
  it("clears a revealed PIN when the parent closes and ignores an outstanding reveal", async () => {
    const view = await load();
    let finish!: (value: unknown) => void;
    rpc.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    view.rerender(<QueryClientProvider client={client}><EmployeeNewPinField userId="target" canManage open={false} /></QueryClientProvider>);
    await act(async () => { finish({ data: { success: true, status: "revealed", pin: "824619" }, error: null }); });
    view.rerender(<QueryClientProvider client={client}><EmployeeNewPinField userId="target" canManage open /></QueryClientProvider>);
    expect(screen.queryByText("824619")).toBeNull();
    expect(screen.getByText("••••••")).toBeTruthy();
  });
});
