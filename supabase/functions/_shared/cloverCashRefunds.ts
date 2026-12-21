// Clover cash refunds for the drawer count (get_live_expected_cash).
//
// Clover records refunds in /refunds, not as negative /payments, so the drawer
// check has to read /refunds and keep only the refunds paid back in cash.
// A refund carries its original payment as a reference ({ payment: { id } });
// the tender comes from the expanded payment, the same-day payments list
// (fetched with expand=tender), or a one-off payment lookup.

export function tenderLabel(t: any): string {
  if (!t) return "";
  if (typeof t === "string") return t.toLowerCase();
  return String(t.label ?? t.labelKey ?? "").toLowerCase();
}

export function isCashTender(t: any): boolean {
  return tenderLabel(t).includes("cash");
}

export function isCashPayment(p: any): boolean {
  return isCashTender(p?.tender);
}

/** Original payment id on a refund, whether payment is an object or a bare id. */
export function refundPaymentId(refund: any): string | null {
  const p = refund?.payment;
  if (!p) return null;
  if (typeof p === "string") return p;
  return p.id ? String(p.id) : null;
}

/** Full amount handed back, in cents (includes tax/tip), always >= 0. */
export function refundAmountCents(refund: any): number {
  return Math.abs(Math.round(Number(refund?.amount ?? 0) || 0));
}

function refundCounts(refund: any): boolean {
  if (!refund) return false;
  if (refund.voided === true || refund.voidReason) return false;
  const result = refund.result ? String(refund.result).toUpperCase() : "SUCCESS";
  return result === "SUCCESS";
}

export interface CashRefundDeps {
  /** Fetch one payment with its tender (for refunds of payments outside the day). */
  fetchPayment: (paymentId: string) => Promise<any>;
}

export interface CashRefundResult {
  cashRefundCents: number;
  cashRefundCount: number;
  refundCount: number;
  /** Refunds whose tender could not be determined (not subtracted). */
  unresolvedCount: number;
}

/**
 * Sum the refunds in `refunds` that were paid back in cash.
 * `dayPayments` is the day's /payments list (with tender expanded).
 */
export async function sumCashRefunds(
  refunds: any[],
  dayPayments: any[],
  deps: CashRefundDeps,
): Promise<CashRefundResult> {
  const byId = new Map<string, any>();
  for (const p of dayPayments ?? []) {
    if (p?.id) byId.set(String(p.id), p);
  }
  const lookedUp = new Map<string, any>();

  let cashRefundCents = 0;
  let cashRefundCount = 0;
  let refundCount = 0;
  let unresolvedCount = 0;

  for (const r of refunds ?? []) {
    if (!refundCounts(r)) continue;
    refundCount += 1;

    // A refund can be paid out on a different tender than the original sale
    // (Clover "overrideMerchantTender"); that tender is what left the drawer.
    let tender: any = r.overrideMerchantTender ?? r.tender ?? null;

    if (!tender && r.payment && typeof r.payment === "object" && r.payment.tender) {
      tender = r.payment.tender;
    }

    const pid = refundPaymentId(r);
    if (!tender && pid && byId.has(pid)) {
      tender = byId.get(pid)?.tender ?? null;
    }

    if (!tender && pid) {
      if (!lookedUp.has(pid)) {
        try {
          lookedUp.set(pid, await deps.fetchPayment(pid));
        } catch (e) {
          console.error(`[clover-sync] refund payment lookup failed for ${pid}:`, e);
          lookedUp.set(pid, null);
        }
      }
      tender = lookedUp.get(pid)?.tender ?? null;
    }

    if (!tender) {
      unresolvedCount += 1;
      console.warn(`[clover-sync] refund ${r.id ?? "?"} tender unresolved; not subtracted from expected cash`);
      continue;
    }

    if (isCashTender(tender)) {
      cashRefundCents += refundAmountCents(r);
      cashRefundCount += 1;
    }
  }

  return { cashRefundCents, cashRefundCount, refundCount, unresolvedCount };
}
