import type Stripe from "stripe";
import { getBilling, getUnitPrice, type Billing } from "./billing-stripe";
import type { CompanyPlan } from "./generated/prisma/client";
import { isSubscribed, type UnitPrice } from "./plan-rules";
import { BY_STRIPE, countUnits, formatDay, getPlan, recordPlan, settle, withPlan, type Tx } from "./plans";
import { prisma } from "./prisma";
import { closeCheckoutSession } from "./stripe";

// Keeps a company's plan and its Stripe subscription in step. Stripe is always
// asked for the current state, so events that arrive late, twice or in the
// wrong order do no harm.

const HOUR_MS = 60 * 60_000;
const appUrl = (path: string) => `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}${path}`;

// Ids from the other mode (test or live) don't count
const customerOf = (plan: CompanyPlan, billing: Billing) => (plan.stripeLive === billing.live ? plan.stripeCustomerId : null);

const date = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000) : null);

const noSubscription = { stripeSubscriptionId: null, subscriptionStatus: null, periodEnd: null, cancelAt: null };

function fieldsOf(subscription: Stripe.Subscription) {
  const periodEnd = date(subscription.items.data[0]?.current_period_end);
  return {
    stripeSubscriptionId: subscription.id,
    subscriptionStatus: subscription.status as string,
    periodEnd,
    cancelAt: date(subscription.cancel_at) ?? (subscription.cancel_at_period_end ? periodEnd : null),
  };
}

// Stripe charges nothing for the first units, and doesn't accept 0 of something
const quantityFor = (units: number) => Math.max(1, units);

async function readSubscription(tx: Tx, before: CompanyPlan, billing: Billing, customer: string) {
  const { stripe } = billing;
  const { data } = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  const newestFirst = [...data].sort((a, b) => b.created - a.created);
  const alive = newestFirst.filter((s) => isSubscribed(s.status));
  // The oldest stays. More than one would charge them twice.
  const current = alive.at(-1);
  for (const extra of alive.slice(0, -1)) {
    console.error(`[billing] Company ${before.companyId} had a second subscription, ${extra.id}, which is cancelled`);
    await stripe.subscriptions.cancel(extra.id, { prorate: true, invoice_now: true });
  }

  const latest = current ?? newestFirst[0];
  const changes = latest ? fieldsOf(latest) : noSubscription;
  const plan = await settle(tx, before, { changes, by: BY_STRIPE });
  if (current && !before.cancelAt !== !changes.cancelAt) {
    await recordPlan(
      tx,
      plan.companyId,
      changes.cancelAt ? "CANCEL_PLANNED" : "CANCEL_UNDONE",
      BY_STRIPE,
      changes.cancelAt ? `Ends ${formatDay(changes.cancelAt)}` : undefined
    );
  }
  return { plan, current };
}

// Reads the subscription from Stripe, then gives Stripe the number of units,
// and pauses it while the company is disabled. Safe to run at any time.
export async function syncBilling(companyId: string): Promise<void> {
  const billing = getBilling();
  if (!billing) return;
  const first = await getPlan(companyId);
  if (!first || first.status === "INTERNAL" || !customerOf(first, billing)) return;

  await withPlan(companyId, async (tx, before) => {
    const customer = customerOf(before, billing);
    if (!customer) return;
    const { current } = await readSubscription(tx, before, billing, customer);
    if (!current) return;

    const company = await tx.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { disabled: true, owner: { select: { email: true } } },
    });
    const item = current.items.data[0];
    const quantity = quantityFor(await countUnits(tx, companyId));
    if (item && item.quantity !== quantity) {
      // Part of a month is charged or credited on the next invoice
      await billing.stripe.subscriptions.update(current.id, {
        items: [{ id: item.id, quantity }],
        proration_behavior: "create_prorations",
      });
    }
    if (!!company.disabled !== !!current.pause_collection) {
      // Months that begin while it is paused are never charged
      await billing.stripe.subscriptions.update(current.id, { pause_collection: company.disabled ? { behavior: "void" } : "" });
    }
    // Invoices go to the owner, also after someone else becomes it
    const email = company.owner?.email;
    if (email && email !== before.billingEmail) {
      await billing.stripe.customers.update(customer, { email });
      await tx.companyPlan.update({ where: { companyId }, data: { billingEmail: email } });
    }
  });
}

// For after a change that is already saved. If Stripe can't be reached, the
// daily job does it.
export async function trySyncBilling(companyId: string): Promise<void> {
  try {
    await syncBilling(companyId);
  } catch (error) {
    console.error(`[billing] Company ${companyId} could not be synced`, error);
  }
}

export type LinkResult = { url: string } | { refused: "not_ready" | "not_owner" | "internal" | "subscribed" | "no_customer" };

const isOwner = async (tx: Tx, companyId: string, userId: string) => (await tx.company.count({ where: { id: companyId, ownerId: userId } })) > 0;

// Opens Stripe's page to add a card and subscribe
export async function startSubscription(companyId: string, userId: string, now = new Date()): Promise<LinkResult> {
  const billing = getBilling();
  if (!billing) return { refused: "not_ready" };
  const { stripe, live, priceId } = billing;
  // Throws if the price isn't set up right
  await getUnitPrice(billing);

  // The customer is saved on its own, so it isn't forgotten if a later step fails
  const ready = await withPlan(companyId, async (tx, plan): Promise<LinkResult | null> => {
    if (!(await isOwner(tx, companyId, userId))) return { refused: "not_owner" };
    if (plan.status === "INTERNAL") return { refused: "internal" };
    if (customerOf(plan, billing)) return null;
    const { name, owner } = await tx.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { name: true, owner: { select: { email: true } } },
    });
    const customer = await stripe.customers.create(
      { name, email: owner?.email ?? undefined, metadata: { companyId } },
      { idempotencyKey: `customer-${companyId}-${plan.createdAt.getTime()}` }
    );
    await tx.companyPlan.update({
      where: { companyId },
      data: { ...noSubscription, stripeLive: live, stripeCustomerId: customer.id, billingEmail: owner?.email, checkoutSessionId: null },
    });
    return null;
  });
  if (ready) return ready;

  const result = await withPlan(companyId, async (tx, before): Promise<LinkResult> => {
    const customer = customerOf(before, billing);
    if (!customer) return { refused: "not_ready" };
    // Only one page at a time can start a subscription
    if (before.checkoutSessionId) await closeCheckoutSession(stripe, before.checkoutSessionId);
    const { plan, current } = await readSubscription(tx, before, billing, customer);
    if (current) return { refused: "subscribed" };

    // Nothing is charged before the trial ends. Stripe wants at least 48 hours.
    const inTrial = plan.trialEndsAt && plan.trialEndsAt > now;
    const trialEnd = inTrial && Math.ceil(Math.max(plan.trialEndsAt!.getTime(), now.getTime() + 49 * HOUR_MS) / 1000);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [{ price: priceId, quantity: quantityFor(await countUnits(tx, companyId)) }],
      payment_method_collection: "always",
      metadata: { companyId },
      subscription_data: { metadata: { companyId }, ...(trialEnd && { trial_end: trialEnd }) },
      success_url: appUrl("/manager/billing?updated=1"),
      cancel_url: appUrl("/manager/billing"),
    });
    await tx.companyPlan.update({ where: { companyId }, data: { checkoutSessionId: session.id } });
    return { url: session.url! };
  });
  return result ?? { refused: "not_ready" };
}

// Opens Stripe's Customer Portal: card, invoices and cancelling
export async function openPortal(companyId: string, userId: string): Promise<LinkResult> {
  const billing = getBilling();
  const plan = await getPlan(companyId);
  if (!billing || !plan) return { refused: "not_ready" };
  if (!(await isOwner(prisma, companyId, userId))) return { refused: "not_owner" };
  const customer = customerOf(plan, billing);
  if (!customer) return { refused: "no_customer" };
  const session = await billing.stripe.billingPortal.sessions.create({ customer, return_url: appUrl("/manager/billing?updated=1") });
  return { url: session.url };
}

export type BillingInfo = {
  available: boolean;
  testMode: boolean;
  price: UnitPrice | null;
  hasCustomer: boolean;
  next: { cents: number; currency: string; date: Date | null } | null;
};

// What only Stripe knows, for the Billing page. The page still works without.
export async function getBillingInfo(plan: CompanyPlan): Promise<BillingInfo> {
  const none: BillingInfo = { available: false, testMode: false, price: null, hasCustomer: false, next: null };
  const billing = getBilling();
  if (!billing || plan.status === "INTERNAL") return none;
  const quietly = <T>(work: Promise<T>) =>
    work.catch((error) => {
      console.error(`[billing] Stripe could not be read for company ${plan.companyId}`, error);
      return null;
    });
  const customer = customerOf(plan, billing);
  const charged = customer && plan.stripeSubscriptionId && isSubscribed(plan.subscriptionStatus) && !plan.cancelAt;
  const [price, invoice] = await Promise.all([
    quietly(getUnitPrice(billing)),
    charged ? quietly(billing.stripe.invoices.createPreview({ customer, subscription: plan.stripeSubscriptionId! })) : null,
  ]);
  return {
    available: !!price,
    testMode: !billing.live,
    price,
    hasCustomer: !!customer,
    next: invoice && { cents: invoice.amount_due, currency: invoice.currency, date: date(invoice.next_payment_attempt) ?? plan.periodEnd },
  };
}

// Anything about one of our customers means: look again
export async function handleBillingEvent(event: Stripe.Event): Promise<"synced" | "ignored"> {
  const billing = getBilling();
  if (!billing || event.livemode !== billing.live) return "ignored";
  const object = event.data.object as { customer?: string | { id: string } | null };
  const customer = typeof object.customer === "string" ? object.customer : object.customer?.id;
  const found = customer ? await prisma.companyPlan.findUnique({ where: { stripeCustomerId: customer } }) : null;
  // For example a rent payment, if both use the same Stripe account
  if (!found) return "ignored";

  if (event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    const attempt = `${invoice.id}:${invoice.attempt_count}`;
    await withPlan(found.companyId, async (tx, plan) => {
      if (plan.lastFailedPayment === attempt) return;
      await tx.companyPlan.update({ where: { companyId: plan.companyId }, data: { lastFailedPayment: attempt } });
      const amount = (invoice.amount_due / 100).toLocaleString("en-US", { style: "currency", currency: invoice.currency });
      await recordPlan(tx, plan.companyId, "PAYMENT_FAILED", BY_STRIPE, amount);
    });
  }
  await syncBilling(found.companyId);
  return "synced";
}
