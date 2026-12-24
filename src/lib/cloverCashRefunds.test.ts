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

  it("live shape: stub tender ({href,id}) on the refund payment falls through to same-day payments", async () => {
    // Real Clover shape from Mullica Hill Dec 20 (two $20 cash refunds).
    const stub = { href: "https://www.clover.com/v3/merchants/M/tenders/8AFW67Y0HCX94", id: "8AFW67Y0HCX94" };
    const payments = [
      { id: "CPFQZVRX46PJT", amount: 2000, tender: cash },
      { id: "QMK6NTBA7NRZE", amount: 2000, tender: cash },
    ];
    const refunds = [
      { id: "2ZEPYF0P4ZH8G", amount: 2000, status: "SUCCESS", voided: false, payment: { id: "CPFQZVRX46PJT", tender: stub, amount: 2000, cashTendered: 2000 } },
      { id: "NCKVS9YASYN9C", amount: 2000, status: "SUCCESS", voided: false, payment: { id: "QMK6NTBA7NRZE", tender: stub, amount: 2000, cashTendered: 2000 } },
    ];
    const res = await sumCashRefunds(refunds, payments, noFetch);
    expect(res.cashRefundCents).toBe(4000);
    expect(res.unresolvedCount).toBe(0);
    expect((37212 - res.cashRefundCents) / 100).toBeCloseTo(332.12, 2);
  });

  it("live shape: stub tender and prior-day payment falls through to payment lookup (Sewell Dec 19 $110)", async () => {
    const stub = { href: "x", id: "18D6ZVTVQW9A2" };
    const fetchPayment = vi.fn(async (id: string) => ({ id, tender: cash }));
    const res = await sumCashRefunds(
      [{ id: "ZV0TNVGWRPYVP", amount: 11000, status: "SUCCESS", payment: { id: "VX7278SX204VR", tender: stub } }],
      [],
      { fetchPayment },
    );
    expect(fetchPayment).toHaveBeenCalledWith("VX7278SX204VR");
    expect(res.cashRefundCents).toBe(11000);
    expect((47975 - res.cashRefundCents) / 100).toBeCloseTo(369.75, 2);
  });

  it("expanded payment.tender label is used directly; failed status skipped", async () => {
    const res = await sumCashRefunds(
      [
        { id: "A", amount: 1000, status: "SUCCESS", payment: { id: "PA", tender: { id: "T", label: "Cash", labelKey: "com.clover.tender.cash" } } },
        { id: "B", amount: 5000, status: "FAIL", payment: { id: "PB", tender: { id: "T", label: "Cash" } } },
      ],
      [],
      noFetch,
    );
    expect(res.cashRefundCents).toBe(1000);
  });
});
