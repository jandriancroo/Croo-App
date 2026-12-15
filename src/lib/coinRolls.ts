/**
 * Coin rolls (wrapped rolls of coins) shared by Safe Count and Drawer Count.
 * One source for roll values so the two count screens never drift apart.
 */

export interface CoinRoll {
  /** Coin name, matching the key used in saved `counts` / `rolls` maps. */
  name: "Penny" | "Nickel" | "Dime" | "Quarter";
  /** Loose coin value in cents. */
  value: number;
  pluralName: string;
  icon: string;
  /** Coins per roll. */
  rollCount: number;
  /** Value of one roll in cents. */
  rollValue: number;
}

/** Standard US roll values: pennies $0.50 (50), nickels $2 (40), dimes $5 (50), quarters $10 (40). */
export const COIN_ROLLS: readonly CoinRoll[] = [
  { name: "Penny", value: 1, pluralName: "Pennies", icon: "¢", rollCount: 50, rollValue: 50 },
  { name: "Nickel", value: 5, pluralName: "Nickels", icon: "5¢", rollCount: 40, rollValue: 200 },
  { name: "Dime", value: 10, pluralName: "Dimes", icon: "10¢", rollCount: 50, rollValue: 500 },
  { name: "Quarter", value: 25, pluralName: "Quarters", icon: "25¢", rollCount: 40, rollValue: 1000 },
];

/**
 * Saved roll counts are untrusted (a row can be hand-edited). Only a
 * non-negative whole number counts; negative, decimal, string, NaN, Infinity
 * or missing values count as 0.
 */
export function sanitizeRollCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** Sanitized roll count for one coin from a saved `rolls` map (missing/invalid map -> 0). */
export function rollCountFor(rolls: unknown, coinName: string): number {
  if (!rolls || typeof rolls !== "object" || Array.isArray(rolls)) return 0;
  return sanitizeRollCount((rolls as Record<string, unknown>)[coinName]);
}

/** Total value of the rolls in a saved `rolls` map, in cents (invalid values count as 0). */
export function rollsTotalCents(rolls: unknown): number {
  return COIN_ROLLS.reduce((sum, coin) => sum + rollCountFor(rolls, coin.name) * coin.rollValue, 0);
}

/** Sanitized copy of a `rolls` map with exactly the four coin keys. */
export function sanitizeRolls(rolls: unknown): Record<string, number> {
  return COIN_ROLLS.reduce<Record<string, number>>((acc, coin) => {
    acc[coin.name] = rollCountFor(rolls, coin.name);
    return acc;
  }, {});
}
