import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BankDepositForm } from "./BankDepositForm";

const mocks = vi.hoisted(() => ({
  from: vi.fn(), toast: vi.fn(), queries: [] as Array<Record<string, unknown>>,
  counts: [{ entry_date: "2026-11-15", created_at: "2026-11-15T19:00:00Z" }],
  freshCounts: [] as Array<{ entry_date: string; created_at: string }>,
  freshError: null as null | { message: string },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "hemet" } }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("./BankVerificationPhoto", () => ({ BankVerificationPhoto: () => null }));
vi.mock("./DepositAuditDialog", () => ({ DepositAuditDialog: () => null }));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: any) => <div>{children}</div>,
  PopoverTrigger: ({ children }: any) => <div>{children}</div>,
  PopoverContent: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({ disabled, onSelect }: any) => <div>
    {[14, 15, 16].map(day => <button key={day} disabled={disabled(new Date(2026, 10, day))}
      onClick={() => onSelect(new Date(2026, 10, day))}>{day}</button>)}
    <button onClick={() => onSelect(new Date(2026, 10, 16))}>Force uncounted</button>
  </div>,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T19:59:00Z"));
  mocks.queries = [];
  mocks.counts = [{ entry_date: "2026-11-15", created_at: "2026-11-15T19:00:00Z" }];
  mocks.freshCounts = [];
  mocks.freshError = null;
  mocks.from.mockImplementation((table: string) => {
    const filters: Record<string, unknown> = { table };
    const query: any = {};
    for (const method of ["select", "eq", "ilike", "lte", "gte", "order", "limit"]) {
      query[method] = (key: string, value: unknown) => {
        filters[method === "eq" || method === "ilike" ? key : `${method}:${key}`] = value ?? key;
        return query;
      };
    }
    const result = () => {
      mocks.queries.push({ ...filters });
      if (table === "location_settings") return { data: null, error: null };
      if (table === "logbook_categories") return { data: { id: String(filters.name).includes("drawer") ? "drawer" : "deposit" }, error: null };
      if (filters.category_id === "deposit") return { data: [], error: null };
      if (filters["limit:1"] === 1) return { data: mocks.freshCounts, error: mocks.freshError };
      if (filters["select:entry_date, created_at"]) {
        return { data: mocks.counts.filter(entry => entry.created_at <= String(filters["lte:created_at"])), error: null };
      }
      return { data: [{ id: "pull", entry_date: "2026-11-15", created_at: "2026-11-15T19:00:00Z", logbook_entry_values: [{ value_text: '{"actualDeposit":100}' }] }], error: null };
    };
    query.maybeSingle = async () => result();
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve);
    return query;
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function openForm() {
  const onSave = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><BankDepositForm onSave={onSave} /></QueryClientProvider>);
  await waitFor(() => expect(mocks.queries.some(q => q["select:entry_date, created_at"])).toBe(true));
  return onSave;
}
async function selectRange() {
  fireEvent.click(screen.getAllByRole("button", { name: "14" })[0]);
  await waitFor(() => expect(screen.getAllByRole("button", { name: "15" })[1]).toBeEnabled());
  fireEvent.click(screen.getAllByRole("button", { name: "15" })[1]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Submit Bank Deposit" })).toBeEnabled());
}

describe("deposit end date count requirement", () => {
  it("loads counted days before selecting a range and leaves start dates unrestricted", async () => {
    await openForm();
    expect(screen.getAllByRole("button", { name: "16" })[0]).toBeEnabled();
    expect(screen.getAllByRole("button", { name: "16" })[1]).toBeDisabled();
    const query = mocks.queries.find(q => q["select:entry_date, created_at"]);
    expect(query).toMatchObject({ location_id: "hemet", category_id: "drawer", "lte:created_at": "2026-11-29T19:59:00.000Z" });
    expect(query).not.toHaveProperty("gte:entry_date");
  });
  it("does not treat a future-created drawer entry as counted", async () => {
    mocks.counts = [{ entry_date: "2026-11-15", created_at: "2026-11-29T20:00:00Z" }];
    await openForm();
    expect(screen.getAllByRole("button", { name: "15" })[1]).toBeDisabled();
  });
  it("rejects an uncounted end date even if selection bypasses the disabled day", async () => {
    await openForm();
    fireEvent.click(screen.getAllByRole("button", { name: "14" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Force uncounted" })[1]);
    expect(screen.queryByRole("button", { name: "Submit Bank Deposit" })).not.toBeInTheDocument();
  });
  it("blocks submission when the fresh server query has no count despite the cached count", async () => {
    const onSave = await openForm();
    await selectRange();
    fireEvent.click(screen.getByRole("button", { name: "Submit Bank Deposit" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
    expect(mocks.queries.at(-1)).toMatchObject({ location_id: "hemet", category_id: "drawer", entry_date: "2026-11-15", "lte:created_at": "2026-11-29T19:59:00.000Z", "limit:1": 1 });
    expect(mocks.toast.mock.calls[0][0].variant).toBe("destructive");
  });
  it("saves unchanged deposit totals when the fresh count exists", async () => {
    mocks.freshCounts = mocks.counts;
    const onSave = await openForm();
    await selectRange();
    fireEvent.click(screen.getByRole("button", { name: "Submit Bank Deposit" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({ startDate: "2026-11-14", endDate: "2026-11-15", totalAmount: 100, daysIncluded: 1 });
  });
  it("does not save when the fresh count query fails", async () => {
    mocks.freshError = { message: "Network failure" };
    const onSave = await openForm();
    await selectRange();
    fireEvent.click(screen.getByRole("button", { name: "Submit Bank Deposit" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
  });
});