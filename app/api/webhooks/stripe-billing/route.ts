import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { handleBillingEvent } from "@/lib/billing";
import { getBilling } from "@/lib/billing-stripe";

// Companies' subscriptions. Rent payments have their own webhook next to this.
export async function POST(req: Request) {
  const billing = getBilling();
  if (!billing) return NextResponse.json({ error: "Billing is not set up" }, { status: 503 });

  // Must be the raw text body, not parsed JSON, or signature checks fail
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = billing.stripe.webhooks.constructEvent(body, signature, billing.webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  // Throws if something fails, so Stripe sends the event again
  await handleBillingEvent(event);
  return NextResponse.json({ received: true });
}
