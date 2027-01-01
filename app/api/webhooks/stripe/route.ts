import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getBankStep } from "@/lib/bank-verification";
import { tellPaymentFailed } from "@/lib/failed-payment";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { handleCheckoutPaid } from "@/lib/stripe-webhook";

export async function POST(req: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!process.env.STRIPE_SECRET_KEY || !webhookSecret) {
    return NextResponse.json({ error: "Online payments are not set up" }, { status: 503 });
  }
  const stripe = getStripe();

  // Must be the raw text body, not parsed JSON, or signature checks fail
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  // A company subscribing to PropManager, if both use the same Stripe account.
  // The webhook next to this one handles it.
  if (event.type.startsWith("checkout.session.") && (event.data.object as Stripe.Checkout.Session).mode === "subscription") {
    return NextResponse.json({ received: true });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "paid") {
        // Throws if a refund fails, so Stripe retries the event (safely)
        await handleCheckoutPaid(session, { db: prisma, stripe });
      } else if (event.type === "checkout.session.completed") {
        // A bank payment: sent, but it takes days to clear. Or not even sent, if
        // the tenant typed in their bank details and has to verify them first.
        // Only from PENDING, because Stripe may deliver this after the news that
        // it paid or failed. If Stripe can't say which, it retries this event.
        const { waiting } = await getBankStep(session.id);
        await prisma.payment.updateMany({
          where: { stripeSessionId: session.id, status: "PENDING" },
          data: { status: waiting ? "VERIFYING" : "PROCESSING" },
        });
      }
      break;
    }

    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      // Only the charge's current session counts. Older sessions, closed when
      // the tenant opened a new one, are ignored.
      const failed = await prisma.payment.updateMany({
        where: { stripeSessionId: session.id, status: { in: ["PENDING", "PROCESSING", "VERIFYING"] } },
        data: { status: "FAILED" },
      });
      // Once, also if Stripe repeats this. Not for a page that was just left.
      if (failed.count > 0 && event.type === "checkout.session.async_payment_failed") await tellPaymentFailed(session.id);
      break;
    }
  }

  // Always return 200 for events you receive, or Stripe keeps retrying
  return NextResponse.json({ received: true });
}
