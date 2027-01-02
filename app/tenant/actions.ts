"use server";

import { redirect } from "next/navigation";
import { getBankStep } from "@/lib/bank-verification";
import { nameCharges } from "@/lib/charges";
import { isCompanyDisabled } from "@/lib/company-status";
import { prisma } from "@/lib/prisma";
import { requireLeaseAccess } from "@/lib/authz";
import { closeCheckoutSession, getStripe } from "@/lib/stripe";

export async function createRentCheckout(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      lease: {
        include: {
          unit: { include: { property: { include: { company: true } } } },
          tenant: { select: { user: { select: { email: true } } } },
        },
      },
    },
  });
  if (!payment) throw new Error("Charge not found");

  // Permission check against the charge's lease
  await requireLeaseAccess(payment.leaseId);

  if (payment.status === "PAID") throw new Error("Already paid");
  if (payment.status === "PROCESSING") throw new Error("Your payment is already being processed.");

  // Online rent all goes to one Stripe account, so not every company has it
  const { company } = payment.lease.unit.property;
  if (!company.onlinePayments || (await isCompanyDisabled(company.id))) throw new Error("Online payments are not available for this home");

  const stripe = getStripe();

  // A bank account that was never verified: pay by card instead. Stripe can't
  // cancel that bank payment, so the charge keeps it, and its link, until the
  // card payment arrives. Should the tenant still verify the account after that,
  // the webhook refunds the second payment.
  const cardInstead = payment.status === "VERIFYING" && !!payment.stripeSessionId;
  if (cardInstead && (await getBankStep(payment.stripeSessionId!)).sent) {
    throw new Error("Your payment is already being processed.");
  }

  // Close the previous Checkout page first, so only one page can ever take
  // money for this charge. If it was already paid there, stop here.
  // FAILED means Stripe told us that page expired or its bank payment failed.
  // Stripe calls a page with a failed bank payment "complete", so don't ask.
  if (payment.stripeSessionId && payment.status !== "FAILED" && !cardInstead) {
    const previous = await closeCheckoutSession(stripe, payment.stripeSessionId);
    if (previous === "completed") {
      throw new Error(
        "Your payment is already being processed. Refresh in a minute to see it."
      );
    }
  }

  const label = (await nameCharges([payment])).get(payment.id)!;

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    // Only shows the ones that are also turned on in the Stripe Dashboard
    allowed_payment_method_types: cardInstead ? ["card"] : ["card", "us_bank_account"],
    // The charge doesn't remember this page, so nothing can close it. Stripe's
    // shortest time is 30 minutes.
    ...(cardInstead && { expires_at: Math.floor(Date.now() / 1000) + 31 * 60 }),
    wallet_options: { link: { display: "never" } },
    // The tenant's, also when a manager opens the page. They may have none yet.
    customer_email: payment.lease.tenant.user.email ?? undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          // Amount always comes from the database, never from the client
          unit_amount: Math.round(Number(payment.amount) * 100),
          product_data: {
            name: payment.periodMonth ? `Rent for ${label}` : label,
            description: `${payment.lease.unit.property.name}, Unit ${payment.lease.unit.unitNumber}`,
          },
        },
      },
    ],
    metadata: { paymentId: payment.id, leaseId: payment.leaseId, companyId: company.id },
    success_url: `${process.env.NEXT_PUBLIC_APP_URL}/tenant/payments?status=success`,
    cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/tenant/payments?status=cancelled`,
  });

  // Reuse the same row for retries. The old session is closed (above), and the
  // webhook finds the charge by metadata.paymentId either way.
  if (!cardInstead) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { stripeSessionId: session.id, status: "PENDING" },
    });
  }

  // redirect() works by throwing, so keep it outside any try/catch
  redirect(session.url!);
}
