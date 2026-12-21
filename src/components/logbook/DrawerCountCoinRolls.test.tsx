import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrawerCountForm, type DrawerCountData } from "./DrawerCountForm";
import { DrawerCountEntry } from "./DrawerCountEntry";
import { COIN_ROLLS, rollsTotalCents, sanitizeRollCount } from "@/lib/coinRolls";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    single: async () => ({ data: null }),
    maybeSingle: async () => ({ data: null }),
    then: (resolve: (v: unknown) => unknown) => resolve({ data: [] }),
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: null } }) },
      from: () => chain,
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
});
vi.mock("@/hooks/useLocation", () => ({ useLocation: () => ({ currentLocation: { id: "store-1", name: "Store" } }) }));

afterEach(() => cleanup());

const zeroCounts = () => ({
  Penny: 0, Nickel: 0, Dime: 0, Quarter: 0,
  "$1 Bill": 0, "$5 Bill": 0, "$10 Bill": 0, "$20 Bill": 0, "$50 Bill": 0, "$100 Bill": 0,
});

/** A drawer count saved before rolls existed (no `rolls` key). */
const oldSaved: DrawerCountData = {
  counts: { ...zeroCounts(), "$20 Bill": 12, Quarter: 10, "$1 Bill": 5 }, // $240 + $2.50 + $5 = $247.50
  expectedDeposit: 45,
  totalDrawer: 247.5,
  actualDeposit: 47.5,
  variance: 2.5,
  removalSuggestions: [
    { denomination: "$20 Bill", count: 2, value: 40 },
    { denomination: "$1 Bill", count: 5, value: 5 },
    { denomination: "Quarter", count: 10, value: 2.5 },
  ],
};

function renderForm(existingData: DrawerCountData | null, onSave = vi.fn()) {
  render(<DrawerCountForm onSave={onSave} existingData={existingData} drawerBank={200} />);
  return onSave;
}

const rollInput = (coin: string) => screen.getByLabelText(`${coin} rolls`) as HTMLInputElement;
const drawerTotal = () => screen.getByText("Total in Drawer").nextSibling;

describe("coin roll constants (shared with Safe Count)", () => {
  it("uses standard US roll values", () => {
    expect(COIN_ROLLS.map((c) => [c.name, c.rollCount, c.rollValue])).toEqual([
      ["Penny", 50, 50],
      ["Nickel", 40, 200],
      ["Dime", 50, 500],
      ["Quarter", 40, 1000],
    ]);
  });
});

describe("DrawerCountForm coin rolls", () => {
  it("shows a Rolls input for Penny, Nickel, Dime and Quarter", () => {
    renderForm(null);
    for (const coin of ["Penny", "Nickel", "Dime", "Quarter"]) expect(rollInput(coin)).toBeInTheDocument();
    expect(screen.getByText("Coin Rolls")).toBeInTheDocument();
  });

  it("adds roll value to the drawer total, deposit and variance, and saves rolls", () => {
    const onSave = renderForm({
      ...oldSaved,
      counts: { ...zeroCounts(), "$20 Bill": 10 },
      expectedDeposit: 30,
      totalDrawer: 200,
      actualDeposit: 0,
      variance: 0,
    });
    // $200 in bills = bank, deposit $0.
    expect(drawerTotal()).toHaveTextContent("$200.00");

    fireEvent.change(rollInput("Quarter"), { target: { value: "2" } }); // +$20
    fireEvent.change(rollInput("Dime"), { target: { value: "1" } }); // +$5
    fireEvent.change(rollInput("Nickel"), { target: { value: "1" } }); // +$2
    fireEvent.change(rollInput("Penny"), { target: { value: "2" } }); // +$1
    // $200 + $28 = $228
    expect(drawerTotal()).toHaveTextContent("$228.00");

    // Roll changes reset "Set Drawer"; set it again to see the summary.
    fireEvent.click(screen.getByRole("button", { name: /Set Drawer/ }));
    expect(screen.getByText("Actual Deposit").nextSibling).toHaveTextContent("$28.00");
    // Expected $30, deposit $28 -> UNDER $2
    expect(screen.getByText("UNDER").parentElement!.parentElement).toHaveTextContent("$2.00");

    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.rolls).toEqual({ Penny: 2, Nickel: 1, Dime: 1, Quarter: 2 });
    expect(saved.totalDrawer).toBe(228);
    expect(saved.actualDeposit).toBe(28);
    expect(saved.variance).toBe(-2);
  });

  it("loose coin input in the rolls block edits the same loose count", () => {
    renderForm(oldSaved);
    const loose = screen.getByLabelText("Quarters loose") as HTMLInputElement;
    expect(loose.value).toBe("10");
    fireEvent.change(loose, { target: { value: "14" } }); // +4 quarters = +$1
    expect(drawerTotal()).toHaveTextContent("$248.50");
  });

  it("leaves rolls out of 'Remove from drawer' but still counts them in the total and deposit", () => {
    const onSave = renderForm({
      ...oldSaved,
      counts: { ...zeroCounts(), "$20 Bill": 10, "$1 Bill": 3 },
      expectedDeposit: 0,
    });
    fireEvent.change(rollInput("Quarter"), { target: { value: "1" } }); // $10
    fireEvent.change(rollInput("Penny"), { target: { value: "1" } }); // $0.50
    // $200 + $3 + $10.50 = $213.50 -> deposit $13.50
    expect(drawerTotal()).toHaveTextContent("$213.50");
    fireEvent.click(screen.getByRole("button", { name: /Set Drawer/ }));
    expect(screen.getByText("Actual Deposit").nextSibling).toHaveTextContent("$13.50");
    expect(screen.getByText("3× $1 Bill")).toBeInTheDocument();
    expect(screen.queryByText(/Quarter roll/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Penny roll/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ roll$/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.removalSuggestions).toEqual([
      { denomination: "$1 Bill", count: 3, value: 3 },
    ]);
    expect(saved.rolls).toEqual({ Penny: 1, Nickel: 0, Dime: 0, Quarter: 1 });
    expect(saved.totalDrawer).toBe(213.5);
    expect(saved.actualDeposit).toBe(13.5);
  });

  it("with only rolls above the bank, shows no 'Remove from drawer' list; deposit still includes the rolls", () => {
    const onSave = renderForm({
      ...oldSaved,
      counts: { ...zeroCounts(), "$20 Bill": 10 }, // exactly the $200 bank
      expectedDeposit: 0,
    });
    fireEvent.change(rollInput("Quarter"), { target: { value: "1" } }); // +$10
    expect(drawerTotal()).toHaveTextContent("$210.00");
    fireEvent.click(screen.getByRole("button", { name: /Set Drawer/ }));
    expect(screen.getByText("Actual Deposit").nextSibling).toHaveTextContent("$10.00");
    // The $10 excess cannot be made from bills/loose coins (only $20 bills),
    // so the list is empty and the whole section is hidden.
    expect(screen.queryByText("Remove from drawer:")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.removalSuggestions).toEqual([]);
    expect(saved.actualDeposit).toBe(10);
  });

  it("partial case: lists only the bills/loose coins it can, with no shortfall note", () => {
    const onSave = renderForm({
      ...oldSaved,
      counts: { ...zeroCounts(), "$20 Bill": 11, "$1 Bill": 3 },
      expectedDeposit: 0,
    });
    fireEvent.change(rollInput("Quarter"), { target: { value: "2" } }); // +$20
    // $220 + $3 + $20 = $243 -> deposit $43. 2x $20 + 3x $1 = $43 listed; rolls not listed.
    fireEvent.click(screen.getByRole("button", { name: /Set Drawer/ }));
    expect(screen.getByText("Actual Deposit").nextSibling).toHaveTextContent("$43.00");
    expect(screen.getByText("2× $20 Bill")).toBeInTheDocument();
    expect(screen.getByText("3× $1 Bill")).toBeInTheDocument();
    expect(screen.queryByText(/roll/i, { selector: "span.text-sm" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.removalSuggestions).toEqual([
      { denomination: "$20 Bill", count: 2, value: 40 },
      { denomination: "$1 Bill", count: 3, value: 3 },
    ]);
  });

  it("shortfall case: listed items add up to less than the deposit, and no roll is listed", () => {
    const onSave = renderForm({
      ...oldSaved,
      counts: { ...zeroCounts(), "$20 Bill": 11 }, // $220
      expectedDeposit: 0,
    });
    fireEvent.change(rollInput("Dime"), { target: { value: "2" } }); // +$10
    // $230 -> deposit $30. 1x $20 fits; the other $10 would need the dime rolls.
    fireEvent.click(screen.getByRole("button", { name: /Set Drawer/ }));
    expect(screen.getByText("Actual Deposit").nextSibling).toHaveTextContent("$30.00");
    expect(screen.getByText("1× $20 Bill")).toBeInTheDocument();
    expect(screen.queryByText(/roll/i, { selector: "span.text-sm" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.removalSuggestions).toEqual([{ denomination: "$20 Bill", count: 1, value: 20 }]);
    expect(saved.actualDeposit).toBe(30);
  });

  it("a saved entry still shows its stored suggestion list, including rolls saved earlier", () => {
    const stored = {
      ...oldSaved,
      rolls: { Penny: 1, Nickel: 0, Dime: 0, Quarter: 1 },
      totalDrawer: 213.5,
      actualDeposit: 13.5,
      removalSuggestions: [
        { denomination: "Quarter roll", count: 1, value: 10 },
        { denomination: "$1 Bill", count: 3, value: 3 },
        { denomination: "Penny roll", count: 1, value: 0.5 },
      ],
    };
    render(<DrawerCountEntry data={stored} createdAt="2026-12-16T20:00:00Z" mode="inline" />);
    expect(screen.getByText("1x Quarter roll")).toBeInTheDocument();
    expect(screen.getByText("1x Penny roll")).toBeInTheDocument();
  });

  it("editing an old count with no rolls starts at 0 rolls and keeps the old total", () => {
    renderForm(oldSaved);
    for (const coin of ["Penny", "Nickel", "Dime", "Quarter"]) expect(rollInput(coin).value).toBe("");
    expect(drawerTotal()).toHaveTextContent("$247.50");
  });

  it("re-saving an old count with no rolls entered keeps totals and suggestions unchanged", () => {
    const onSave = renderForm(oldSaved);
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.rolls).toEqual({ Penny: 0, Nickel: 0, Dime: 0, Quarter: 0 });
    expect(saved.totalDrawer).toBe(247.5);
    expect(saved.actualDeposit).toBe(47.5);
    expect(saved.variance).toBe(2.5);
    expect(saved.removalSuggestions).toEqual(oldSaved.removalSuggestions);
  });
});

describe("untrusted rolls", () => {
  it("accepts only non-negative whole numbers", () => {
    expect(sanitizeRollCount(3)).toBe(3);
    expect(sanitizeRollCount(0)).toBe(0);
    for (const bad of [-1, 1.5, "2", "abc", NaN, Infinity, null, undefined, true, {}, []]) {
      expect(sanitizeRollCount(bad)).toBe(0);
    }
    expect(rollsTotalCents({ Quarter: -5, Dime: "3", Nickel: 2.5, Penny: 4 })).toBe(4 * 50);
    expect(rollsTotalCents(null)).toBe(0);
    expect(rollsTotalCents([1, 2])).toBe(0);
    expect(rollsTotalCents("Quarter: 3")).toBe(0);
  });

  it("form ignores bad saved roll values when totaling and re-saving", () => {
    const bad = { ...oldSaved, rolls: { Quarter: -3, Dime: "4", Nickel: 1.5, Penny: NaN } } as unknown as DrawerCountData;
    const onSave = renderForm(bad);
    expect(drawerTotal()).toHaveTextContent("$247.50");
    fireEvent.click(screen.getByRole("button", { name: "Save Drawer Count" }));
    const saved = onSave.mock.calls[0][0] as DrawerCountData;
    expect(saved.rolls).toEqual({ Penny: 0, Nickel: 0, Dime: 0, Quarter: 0 });
    expect(saved.totalDrawer).toBe(247.5);
  });

  it("typed negative or decimal rolls never go below zero or add fractions", () => {
    renderForm(oldSaved);
    fireEvent.change(rollInput("Quarter"), { target: { value: "-2" } });
    expect(drawerTotal()).toHaveTextContent("$247.50");
    fireEvent.change(rollInput("Quarter"), { target: { value: "1.9" } });
    expect(drawerTotal()).toHaveTextContent("$257.50");
  });
});

describe("DrawerCountEntry backward compatibility", () => {
  const createdAt = "2026-12-10T20:00:00Z";

  it("old count with no rolls renders with no Coin Rolls section and its saved totals", () => {
    render(<DrawerCountEntry data={oldSaved} createdAt={createdAt} mode="inline" />);
    expect(screen.queryByText("Coin Rolls")).not.toBeInTheDocument();
    expect(screen.getByText("Total Drawer:").nextSibling).toHaveTextContent("$247.50");
    expect(screen.getByText("Actual Deposit:").nextSibling).toHaveTextContent("$47.50");
    expect(screen.getByText("$20 Bill")).toBeInTheDocument();
  });

  it("rolls saved as all zero show no Coin Rolls section", () => {
    render(<DrawerCountEntry data={{ ...oldSaved, rolls: { Penny: 0, Nickel: 0, Dime: 0, Quarter: 0 } }} createdAt={createdAt} mode="inline" />);
    expect(screen.queryByText("Coin Rolls")).not.toBeInTheDocument();
  });

  it("shows rolls above zero and displays the saved totalDrawer as stored", () => {
    render(<DrawerCountEntry data={{ ...oldSaved, rolls: { Penny: 0, Nickel: 0, Dime: 1, Quarter: 2 }, totalDrawer: 272.5 }} createdAt={createdAt} mode="inline" />);
    const section = screen.getByText("Coin Rolls").parentElement as HTMLElement;
    expect(within(section).getByText("Quarter Rolls").nextSibling).toHaveTextContent("2");
    expect(within(section).getByText("Dime Rolls").nextSibling).toHaveTextContent("1");
    expect(within(section).queryByText("Penny Rolls")).not.toBeInTheDocument();
    expect(screen.getByText("Total Drawer:").nextSibling).toHaveTextContent("$272.50");
  });

  it("never recalculates an old saved totalDrawer, even if it disagrees with counts", () => {
    render(<DrawerCountEntry data={{ ...oldSaved, totalDrawer: 999 }} createdAt={createdAt} mode="inline" />);
    expect(screen.getByText("Total Drawer:").nextSibling).toHaveTextContent("$999.00");
  });

  it("hides bad roll values (negative, decimal, string) in the saved entry", () => {
    const bad = { ...oldSaved, rolls: { Quarter: -2, Dime: 1.5, Nickel: "3", Penny: "x" } } as unknown as DrawerCountData;
    render(<DrawerCountEntry data={bad} createdAt={createdAt} mode="inline" />);
    expect(screen.queryByText("Coin Rolls")).not.toBeInTheDocument();
    cleanup();
    const mixed = { ...oldSaved, rolls: { Quarter: 1, Dime: -1, Nickel: "3" } } as unknown as DrawerCountData;
    render(<DrawerCountEntry data={mixed} createdAt={createdAt} mode="inline" />);
    expect(screen.getByText("Quarter Rolls")).toBeInTheDocument();
    expect(screen.queryByText("Dime Rolls")).not.toBeInTheDocument();
    expect(screen.queryByText("Nickel Rolls")).not.toBeInTheDocument();
  });
});
