import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  aggregateWeeklySales,
  weekDateRange,
  weeklySalesSummaryText,
} from "./weeklySummarySales.ts";

const WEEK_START = "2026-12-21";
const WEEK_END = "2026-12-27";
const DATES = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];

// Dec 21-27, 2026 rows shaped like sales_cache (numeric comes back as number or string).
const cloverSewell = [
  { sale_date: "2026-12-21", net_sales: 2100.11 },
  { sale_date: "2026-12-22", net_sales: "2300.22" },
  { sale_date: "2026-12-23", net_sales: 2400.33 },
  { sale_date: "2026-12-24", net_sales: 2500.44 },
  { sale_date: "2026-12-26", net_sales: 3100.55 },
  { sale_date: "2026-12-27", net_sales: 3533.42 },
];
const cloverMullicaHill = DATES.map((d, i) => ({ sale_date: d, net_sales: 1000 + i }));
const toastHayward = DATES.map((d, i) => ({ sale_date: d, net_sales: 3900.5 + i * 10 }));
const alohaVirginiaSt = DATES.map((d, i) => ({ sale_date: d, net_sales: 2000.25 + i * 5 }));
const qubeyondBlaze = DATES.map((d, i) => ({ sale_date: d, net_sales: 4000 + i * 100 }));

Deno.test("week range is Mon-Sun in order", () => {
  assertEquals(weekDateRange(WEEK_START, WEEK_END), DATES);
});

Deno.test("Clover store (Sewell): sums net_sales, closed Christmas shows $0", () => {
  const r = aggregateWeeklySales(cloverSewell, WEEK_START, WEEK_END);
  assertEquals(r.hasSalesData, true);
  assertEquals(r.daysWithRows, 6);
  assertEquals(r.totalSales, 15935.07);
  assertEquals(r.dailySales.map((d) => d.date), DATES);
  assertEquals(r.dailySales[4], { date: "2026-12-25", sales: 0 });
  assertEquals(r.dailySales[1], { date: "2026-12-22", sales: 2300.22 });
  assertEquals(weeklySalesSummaryText(r.totalSales), "Total weekly sales: $15,935.07.");
});

Deno.test("Clover / Toast / Aloha / QuBeyond stores all aggregate the same way", () => {
  for (const rows of [cloverMullicaHill, toastHayward, alohaVirginiaSt, qubeyondBlaze]) {
    const r = aggregateWeeklySales(rows, WEEK_START, WEEK_END);
    const expected = Math.round(rows.reduce((s, x) => s + x.net_sales, 0) * 100) / 100;
    assertEquals(r.totalSales, expected);
    assertEquals(r.dailySales.length, 7);
    assertEquals(r.dailySales.map((d) => d.sales), rows.map((x) => x.net_sales));
  }
});

Deno.test("daily_sales is ordered by date even when rows arrive shuffled, and ignores rows outside the week", () => {
  const shuffled = [
    { sale_date: "2026-12-27", net_sales: 7 },
    { sale_date: "2026-12-20", net_sales: 999 },
    { sale_date: "2026-12-23", net_sales: 3 },
    { sale_date: "2026-12-28", net_sales: 999 },
    { sale_date: "2026-12-21", net_sales: 1 },
  ];
  const r = aggregateWeeklySales(shuffled, WEEK_START, WEEK_END);
  assertEquals(r.dailySales.map((d) => d.date), DATES);
  assertEquals(r.dailySales.map((d) => d.sales), [1, 0, 3, 0, 0, 0, 7]);
  assertEquals(r.totalSales, 11);
});

Deno.test("zero-sales day stored as a 0 row stays $0 and still counts as data", () => {
  const rows = DATES.map((d) => ({ sale_date: d, net_sales: d === "2026-12-25" ? 0 : 100 }));
  const r = aggregateWeeklySales(rows, WEEK_START, WEEK_END);
  assertEquals(r.daysWithRows, 7);
  assertEquals(r.dailySales[4].sales, 0);
  assertEquals(r.totalSales, 600);
});

Deno.test("duplicate rows for one day are summed", () => {
  const r = aggregateWeeklySales(
    [{ sale_date: "2026-12-21", net_sales: 10.1 }, { sale_date: "2026-12-21", net_sales: 5.2 }],
    WEEK_START,
    WEEK_END,
  );
  assertEquals(r.dailySales[0].sales, 15.3);
  assertEquals(r.totalSales, 15.3);
});

Deno.test("floating point sums are rounded to cents", () => {
  const r = aggregateWeeklySales(
    [{ sale_date: "2026-12-21", net_sales: 0.1 }, { sale_date: "2026-12-22", net_sales: 0.2 }],
    WEEK_START,
    WEEK_END,
  );
  assertEquals(r.totalSales, 0.3);
});

Deno.test("no sales_cache rows -> $0, empty daily list, unavailable text", () => {
  for (const rows of [[], null, undefined]) {
    const r = aggregateWeeklySales(rows as any, WEEK_START, WEEK_END);
    assertEquals(r, { totalSales: 0, dailySales: [], hasSalesData: false, daysWithRows: 0 });
  }
  assertEquals(weeklySalesSummaryText(0), "Weekly sales data unavailable.");
});

Deno.test("rows only outside the week count as no data", () => {
  const r = aggregateWeeklySales([{ sale_date: "2026-12-14", net_sales: 500 }], WEEK_START, WEEK_END);
  assertEquals(r.hasSalesData, false);
  assertEquals(r.dailySales, []);
});

Deno.test("bad net_sales values count as 0 instead of NaN", () => {
  const r = aggregateWeeklySales(
    [{ sale_date: "2026-12-21", net_sales: null }, { sale_date: "2026-12-22", net_sales: "abc" }],
    WEEK_START,
    WEEK_END,
  );
  assertEquals(r.totalSales, 0);
  assertEquals(r.hasSalesData, true);
});
