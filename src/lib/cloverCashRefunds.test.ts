import { describe, it, expect, vi } from "vitest";
import {
  sumCashRefunds,
  refundPaymentId,
  refundAmountCents,
} from "../../supabase/functions/_shared/cloverCashRefunds";

const cash = { id: "T_CASH", label: "Cash", labelKey: "com.clover.tender.cash" };
const credit = { id: "T_CC", label: "Credit Card", labelKey: "com.clover.tender.credit_card" };

const noFetch = { fetchPayment: vi.fn(async () => { throw new Error("should not fetch"); }) };

describe("clover cash refunds for expected drawer cash", () => {
  it("Mullica Hill Dec 20: $40.00 cash refund via same-day payment lookup", async () => {
    const payments = [
      { id: "P1", amount: 37212, tender: cash },
      { id: "P2", amount: 1200, tender: credit },
    ];
    const refunds = [{ id: "R1", amount: 4000, taxAmount: 250, payment: { id: "P1" } }];
    const res = await sumCashRefunds(refunds, payments, noFetch);
    expect(res.cashRefundCents).toBe(4000);
    expect(res.cashRefundCount).toBe(1);
    // 372.12 - 40.00 = 332.12
    expect(Math.round((37212 - res.cashRefundCents)) / 100).toBe(332.12);
    expect(noFetch.fetchPayment).not.toHaveBeenCalled();
  });

  it("ignores card refunds", async () => {
    const payments = [{ id: "P2", amount: 1200, tender: credit }];
    const res = await sumCashRefunds([{ id: "R2", amount: 11000, payment: { id: "P2" } }], payments, noFetch);
    expect(res.cashRefundCents).toBe(0);
    expect(res.refundCount).toBe(1);
  });

  it("uses expanded payment tender when present", async () => {
    const res = await sumCashRefunds(
      [{ id: "R3", amount: 500, payment: { id: "PX", tender: cash } }],
      [],
      noFetch,
    );
    expect(res.cashRefundCents).toBe(500);
  });

  it("looks up a prior-day payment once when it is not in the day's payments", async () => {
    const fetchPayment = vi.fn(async (id: string) => ({ id, tender: cash }));
    const res = await sumCashRefunds(
      [
        { id: "R4", amount: 1000, payment: { id: "OLD" } },
        { id: "R5", amount: 250, payment: { id: "OLD" } },
      ],
      [],
      { fetchPayment },
    );
    expect(fetchPayment).toHaveBeenCalledTimes(1);
    expect(res.cashRefundCents).toBe(1250);
  });

  it("prefers overrideMerchantTender (refund paid out as cash)", async () => {
    const payments = [{ id: "P2", amount: 1200, tender: credit }];
    const res = await sumCashRefunds(
      [{ id: "R6", amount: 700, payment: { id: "P2" }, overrideMerchantTender: cash }],
      payments,
      noFetch,
    );
    expect(res.cashRefundCents).toBe(700);
  });

  it("skips voided refunds and leaves unresolved refunds unsubtracted", async () => {
    const fetchPayment = vi.fn(async () => { throw new Error("404"); });
    const res = await sumCashRefunds(
      [
        { id: "R7", amount: 900, voided: true, payment: { id: "P1" } },
        { id: "R8", amount: 300, payment: { id: "GONE" } },
        { id: "R9", amount: 300 },
      ],
      [{ id: "P1", tender: cash }],
      { fetchPayment },
    );
    expect(res.cashRefundCents).toBe(0);
    expect(res.refundCount).toBe(2);
    expect(res.unresolvedCount).toBe(2);
  });

  it("helpers", () => {
    expect(refundPaymentId({ payment: "ABC" })).toBe("ABC");
    expect(refundPaymentId({ payment: { id: "XYZ" } })).toBe("XYZ");
    expect(refundPaymentId({})).toBeNull();
    expect(refundAmountCents({ amount: -4000 })).toBe(4000);
  });
});
