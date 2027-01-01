import type Stripe from "stripe";
import { methodLabel, money, nameCharges, type ChargeEvent } from "./charges";
import type { Payment } from "./generated/prisma/client";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// What happened to the payments on a lease, for its History. Each event has a
// key, so the same news, which Stripe may send more than once, is kept once.

type Charge = Pick<Payment, "id" | "leaseId" | "amount" | "periodMonth">;

// One PAID event per charge: a second payment for it is refunded
export const paidKey = (paymentId: string) => `paid-${paymentId}`;

// The charge's name is copied, as cancelling a charge deletes it
async function describe(charge: Charge) {
  return { paymentId: charge.id, leaseId: charge.leaseId, amount: charge.amount, charge: (await nameCharges([charge])).get(charge.id)! };
}

// Something Stripe told us. Throws if it can't be saved, so that Stripe sends
// the event again. Before the migration has run it is left out.
async function recordOnline(
  charge: Charge,
  event: { key: string; action: "PAID" | "VERIFYING" | "FAILED" | "REFUNDED" | "DUPLICATE_REFUNDED" | "REFUND_FAILED"; amount?: number; method?: string | null }
): Promise<void> {
  const data = { ...(await describe(charge)), ...event };
  try {
    await prisma.paymentEvent.createMany({ data, skipDuplicates: true });
  } catch (error) {
    if (!tablesMissing(error)) throw error;
  }
}

export async function recordPaid(paymentId: string): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (payment?.status === "PAID") await recordOnline(payment, { key: paidKey(payment.id), action: "PAID", method: payment.method });
}

// Only if the charge still has this Checkout page and status, as news can be old
export async function recordBankStep(sessionId: string, action: "VERIFYING" | "FAILED"): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { stripeSessionId: sessionId } });
  if (payment?.status === action) await recordOnline(payment, { key: `${action.toLowerCase()}-${sessionId}`, action });
}

// Made by the app for a second payment, or by hand in the Stripe Dashboard
export async function recordRefund(paymentId: string, refund: Pick<Stripe.Refund, "id" | "amount" | "reason">, failed = false): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) return;
  await recordOnline(payment, {
    key: failed ? `${refund.id}-failed` : refund.id,
    action: failed ? "REFUND_FAILED" : refund.reason === "duplicate" ? "DUPLICATE_REFUNDED" : "REFUNDED",
    amount: refund.amount / 100,
  });
}

// Marks a charge as paid by hand, together with its history. Returns false if
// it was paid just before.
export async function markPaidByHand(charge: Charge, method: string, byName: string): Promise<boolean> {
  const event = await describe(charge);
  const paid = {
    // Only if a Stripe payment didn't land in the meantime
    where: { id: charge.id, status: { not: "PAID" as const } },
    // Without the session, a bank payment that still arrives counts as a second one and is refunded
    data: { status: "PAID" as const, paidAt: new Date(), method, stripeSessionId: null },
  };
  try {
    return await prisma.$transaction(async (tx) => {
      if ((await tx.payment.updateMany(paid)).count === 0) return false;
      await tx.paymentEvent.createMany({ data: { ...event, key: paidKey(charge.id), action: "PAID", method, byName }, skipDuplicates: true });
      return true;
    });
  } catch (error) {
    if (!tablesMissing(error)) throw error;
    return (await prisma.payment.updateMany(paid)).count > 0;
  }
}

const ONLINE = ["card", "link", "us_bank_account"];

// Payments from before this history was kept are made up from the charge. Who
// recorded one by hand isn't known then.
export async function getPaymentHistory(leaseId: string, tenantName: string, payments: Payment[], names: Map<string, string>): Promise<ChargeEvent[]> {
  const events = await prisma.paymentEvent.findMany({ where: { leaseId } }).catch((error) => {
    if (tablesMissing(error)) return [];
    throw error;
  });
  const keys = new Set(events.map((e) => e.key));
  const earlier = payments
    .filter((p) => p.status === "PAID" && p.paidAt && !keys.has(paidKey(p.id)))
    .map((p) => ({
      key: paidKey(p.id),
      action: "PAID" as const,
      amount: p.amount,
      charge: names.get(p.id)!,
      method: p.method,
      byName: !p.method || ONLINE.includes(p.method) ? null : "A manager",
      createdAt: p.paidAt!,
    }));

  return [...events, ...earlier].map((e): ChargeEvent => {
    const amount = money(Number(e.amount));
    const shown = { key: e.key, at: e.createdAt };
    const how = e.method ? methodLabel(e.method) : null;
    switch (e.action) {
      case "PAID":
        if (e.byName) return { ...shown, who: e.byName, what: `marked as paid: ${e.charge}, ${amount}${how ? ` (${how})` : ""}` };
        return { ...shown, who: tenantName, what: `paid online${how ? ` by ${how}` : ""}: ${e.charge}, ${amount}` };
      case "VERIFYING":
        return { ...shown, who: tenantName, what: `started a bank payment, and has to verify the bank account before it is sent: ${e.charge}, ${amount}` };
      case "FAILED":
        return { ...shown, who: tenantName, what: `made a bank payment that failed: ${e.charge}, ${amount}` };
      case "REFUNDED":
        return { ...shown, who: "Stripe", what: `refunded ${amount} to the tenant: ${e.charge}` };
      case "DUPLICATE_REFUNDED":
        return { ...shown, who: "Stripe", what: `refunded ${amount} to the tenant, as a second payment: ${e.charge}` };
      case "REFUND_FAILED":
        return { ...shown, who: "Stripe", what: `couldn't refund ${amount} to the tenant: ${e.charge}`, warning: "The tenant didn't get this money back, so it has to be returned another way." };
    }
  });
}
