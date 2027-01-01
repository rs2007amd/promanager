import type { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";
import { getStripe } from "./stripe";

// A tenant who types in their bank details, instead of signing in to their
// bank, first has to confirm a small deposit on Stripe's page. That takes a day
// or two, and until then nothing is paid: the charge is VERIFYING and still
// owed. Stripe gives up after 10 days, which arrives as a failed payment.

export type BankStep = {
  waiting: boolean; // for the tenant to verify the account
  sent: boolean; // the payment is on its way
  verifyUrl: string | null; // Stripe's page for it
};

// Where the bank payment of a completed Checkout page stands. Throws if Stripe can't say.
export async function getBankStep(sessionId: string): Promise<BankStep> {
  const session = await getStripe().checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] }, { timeout: 5000, maxNetworkRetries: 0 });
  const intent = typeof session.payment_intent === "object" ? session.payment_intent : null;
  return {
    waiting: intent?.status === "requires_action",
    sent: intent?.status === "processing" || intent?.status === "succeeded",
    verifyUrl: intent?.next_action?.verify_with_microdeposits?.hosted_verification_url ?? null,
  };
}

// Stripe doesn't tell the rent webhook that an account was verified, so this
// asks, and moves those charges on to PROCESSING. Returns the links for the
// ones still waiting. Never throws: without an answer they stay as they are.
export async function refreshVerifying(where: Prisma.PaymentWhereInput): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  try {
    const waiting = await prisma.payment.findMany({
      where: { AND: [where, { status: "VERIFYING", stripeSessionId: { not: null } }] },
      select: { id: true, stripeSessionId: true },
    });
    await Promise.all(
      waiting.map(async ({ id, stripeSessionId }) => {
        try {
          const step = await getBankStep(stripeSessionId!);
          if (step.sent) await prisma.payment.updateMany({ where: { id, stripeSessionId, status: "VERIFYING" }, data: { status: "PROCESSING" } });
          else if (step.waiting && step.verifyUrl) links.set(id, step.verifyUrl);
        } catch (error) {
          console.error("Could not ask Stripe about a bank account to verify", id, error);
        }
      })
    );
  } catch (error) {
    // Also in the minutes before the migration has run
    console.error("Could not look for bank accounts to verify", error);
  }
  return links;
}
