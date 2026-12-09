import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyPunchPinCard } from "./MyPunchPinCard";
import { PinMigrationHealthPanel } from "./PinMigrationHealthPanel";
const rpc = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "self" } }) }));
vi.mock("sonner", () => ({ toast }));
let client: QueryClient;
let finish: (value: unknown) => void;
const mount = (ui: React.ReactNode) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};
beforeEach(() => {
  rpc.mockReset(); toast.error.mockReset(); toast.success.mockReset();
  rpc.mockImplementation(async (name: string) => {
    if (name === "get_punch_pin_for_user") return { data: [], error: null };
    if (name === "get_pin_migration_health") return { data: [{ id: "target", full_name: "Tara Target", pin_pending: null, pin_pending_plaintext: null, pin_pending_set_at: null, location_ids: [], location_names: [] }], error: null };
    return new Promise(resolve => { finish = resolve; });
  });
});
afterEach(() => { cleanup(); client?.clear(); });
describe("existing PIN setters show busy state and server messages", () => {
  it.each(["That PIN isn't available. Pick a different one.", "Too many tries. Wait 15 minutes and try again."])("self save: %s", async message => {
    mount(<MyPunchPinCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Set my 6-digit PIN" }));
    fireEvent.change(screen.getByLabelText("New 6-digit PIN", { exact: true }), { target: { value: "824619" } });
    fireEvent.change(screen.getByLabelText("Confirm PIN", { exact: true }), { target: { value: "824619" } });
    fireEvent.click(screen.getByRole("button", { name: "Save PIN" }));
    expect(screen.getByRole("button", { name: "Save PIN" })).toBeDisabled();
    expect(rpc).toHaveBeenCalledWith("set_pending_punch_pin", { p_pin: "824619" });
    await act(async () => { finish({ data: { success: false, error: message }, error: null }); });
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(screen.getByRole("button", { name: "Save PIN" })).toBeEnabled();
  });
  it("health panel save shows busy state and the duplicate error", async () => {
    mount(<PinMigrationHealthPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Set on behalf" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate PIN" }));
    fireEvent.click(screen.getByRole("button", { name: "Save PIN for user" }));
    expect(screen.getByRole("button", { name: "Save PIN for user" })).toBeDisabled();
    expect(rpc).toHaveBeenCalledWith("admin_set_pending_punch_pin", { p_target_user_id: "target", p_pin: expect.stringMatching(/^\d{6}$/) });
    const message = "That PIN is already in use. Pick or generate a different one.";
    await act(async () => { finish({ data: { success: false, error: message }, error: null }); });
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(screen.getByRole("button", { name: "Save PIN for user" })).toBeEnabled();
    expect(rpc.mock.calls.some(([name]) => name === "log_pin_nudge")).toBe(false);
  });
});
