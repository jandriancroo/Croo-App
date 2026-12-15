// Viewer in Pacific, store in Central: formatStore (used by schedule history,
// alerts, temp logs, tasks, inventory, Sales Summary, labor rule history) shows store time.
process.env.TZ = "America/Los_Angeles";

import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  let table = "";
  for (const k of ["select", "eq"]) chain[k] = () => chain;
  chain.single = async () =>
    table === "location_settings" ? { data: { timezone: "America/Chicago" }, error: null } : { data: null, error: null };
  return { supabase: { from: (t: string) => { table = t; return chain; } } };
});
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "georgetown" } }) }));

import { useLocationTimezone } from "./useLocationTimezone";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe("useLocationTimezone().formatStore", () => {
  it("formats in the store zone once loaded (8:04 PM CT, not 6:04 PM PT)", async () => {
    const { result } = renderHook(() => useLocationTimezone(), { wrapper });
    await waitFor(() => expect(result.current.timezone).toBe("America/Chicago"));
    expect(result.current.formatStore("2026-12-15T02:04:00Z", "MMM d 'at' h:mm a")).toBe("Dec 14 at 8:04 PM");
  });
});
