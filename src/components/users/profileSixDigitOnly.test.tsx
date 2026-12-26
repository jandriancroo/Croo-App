import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { EmployeeProfileDialog } from "./EmployeeProfileDialog";
import { MyPunchPinCard } from "./MyPunchPinCard";

// 0169 cutover (Jordan): profiles must not show the old 4-digit PIN anymore.
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "me", user_metadata: {} } }) }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdmin: true, isManager: false, isSuperAdmin: true, canManageAllLocations: true }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useDuo", () => ({ useDuo: () => ({ isDuo: false }) }));
vi.mock("@/hooks/useOriginalShiftStats", () => ({ useOriginalShiftStats: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/useUserManagementData", () => ({ getUserStatusDisplay: () => ({ variant: "default", label: "Active" }) }));
vi.mock("@/components/Layout", () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/lib/permanentDelete", () => ({ canPermanentlyDelete: () => true }));
vi.mock("./PermanentDeleteEmployeeDialog", () => ({ default: () => null }));
vi.mock("@/components/ImageCropDialog", () => ({ ImageCropDialog: () => null }));
vi.mock("@/components/users/ToastLinkField", () => ({ ToastLinkField: () => null }));
vi.mock("@/components/users/EmployeeRecordsSection", () => ({ EmployeeRecordsSection: () => null }));
vi.mock("@/components/users/I9DocumentsSection", () => ({ I9DocumentsSection: () => null }));
vi.mock("@/components/users/I9RequestDialog", () => ({ I9RequestDialog: () => null }));
vi.mock("@/components/PhotoPickerButton", () => ({ PhotoPickerButton: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (...a: unknown[]) => rpc(...a),
  functions: { invoke: () => { throw new Error("No sends allowed in this test"); } },
  from: (table: string) => {
    const result = () => ({ data: table === "user_locations" ? [] : table === "profiles" ? { all_locations_enabled: false, full_name: "Fixture Employee" } : table === "locations" ? [] : [], error: null });
    const q: any = { select: () => q, eq: () => q, in: () => q, order: () => q, single: async () => result(), maybeSingle: async () => result(),
      then: (resolve: any) => resolve(result()), insert: () => q, update: () => q, delete: () => q };
    return q;
  },
} }));

const employee = { id: "other", full_name: "Fixture Employee", email: "fixture@example.invalid", profile_photo_url: null, phone_number: null, birthday: null, employee_pin: "4821", created_at: "2026-12-07T12:00:00Z", is_active: true, appears_on_schedule: true, first_login_at: null };
const wrap = (children: React.ReactNode) => <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>;

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) => name === "get_punch_pin_for_user"
    ? { data: [{ pin_pending: "hash", pin_pending_plaintext: "739204", pin_pending_set_at: null }], error: null }
    : { data: "4821", error: null });
});
afterEach(() => cleanup());

describe("profiles show only the 6-digit PIN", () => {
  it("Employee Profile dialog has no 4-digit (legacy) field and never asks for the 4-digit PIN", async () => {
    render(wrap(<EmployeeProfileDialog dock open onOpenChange={vi.fn()} user={employee as any}
      availableLocations={[{ id: "a", name: "Sandbox A" }]} currentLocationId="a" onUserUpdated={vi.fn()} onResetPassword={vi.fn()}
      onSetTempPassword={vi.fn()} onOpenWageDialog={vi.fn()} onOpenWageHistory={vi.fn()} onResendInvite={vi.fn()} />));
    expect(await screen.findByText("Punch Clock PIN")).toBeTruthy();
    expect(screen.queryByText("4-digit (legacy)")).toBeNull();
    expect(screen.queryByText("4-digit PIN for punch clock")).toBeNull();
    expect(screen.queryByText("Punch Clock PINs")).toBeNull();
    expect(rpc).not.toHaveBeenCalledWith("admin_get_employee_pin", expect.anything());
  });

  it("Employee Profile save never writes the old 4-digit column", () => {
    const src = readFileSync("src/components/users/EmployeeProfileDialog.tsx", "utf8");
    expect(src).not.toMatch(/employee_pin: employeePin/);
  });

  it("My Profile PIN card reads as the active punch PIN, not a flip-night preview", async () => {
    render(wrap(<MyPunchPinCard />));
    expect(await screen.findByText("Punch clock PIN")).toBeTruthy();
    expect(screen.getByText(/Use this 6-digit PIN at the punch clock/)).toBeTruthy();
    expect(screen.queryByText(/flip night/i)).toBeNull();
    expect(screen.queryByText(/4-digit/)).toBeNull();
  });

  it("admin 6-digit PIN field copy no longer mentions the 4-digit PIN", () => {
    const src = readFileSync("src/components/users/EmployeeNewPinField.tsx", "utf8");
    expect(src).not.toMatch(/4-digit/);
    expect(src).toContain("6-digit punch PIN");
  });
});
