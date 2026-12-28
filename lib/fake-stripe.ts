import type Stripe from "stripe";

// For tests: the parts of Stripe that billing uses, kept in memory

type Sub = {
  id: string;
  customer: string;
  status: string;
  created: number;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  pause_collection: { behavior: string } | null;
  items: { data: { id: string; quantity: number; current_period_end: number }[] };
  trial_end?: number;
};

export function fakeStripe() {
  let next = 0;
  const id = (kind: string) => `${kind}_${++next}_${Math.random().toString(36).slice(2, 8)}`;
  const seconds = (date = new Date()) => Math.floor(date.getTime() / 1000);
  const customers = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, { id: string; status: string; url: string; params: Stripe.Checkout.SessionCreateParams }>();
  const subs = new Map<string, Sub>();
  const updates: { id: string; params: Stripe.SubscriptionUpdateParams }[] = [];
  const price = {
    id: "price_test",
    active: true,
    currency: "usd",
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
    tiers_mode: "graduated",
    tiers: [
      { up_to: 3 as number | null, unit_amount: 0, flat_amount: null },
      { up_to: null as number | null, unit_amount: 200, flat_amount: null },
    ],
  };
  const failure = { on: false };
  const call = async <T>(run: () => T): Promise<T> => {
    if (failure.on) throw new Error("Stripe is down");
    return run();
  };

  const stripe = {
    prices: { retrieve: () => call(() => price) },
    customers: {
      create: (params: Record<string, unknown>) =>
        call(() => {
          const customer = { id: id("cus"), ...params };
          customers.set(customer.id, customer);
          return customer;
        }),
      update: (key: string, params: Record<string, unknown>) => call(() => Object.assign(customers.get(key)!, params)),
    },
    checkout: {
      sessions: {
        create: (params: Stripe.Checkout.SessionCreateParams) =>
          call(() => {
            const session = { id: id("cs"), status: "open", url: `https://checkout.test/${next}`, params };
            sessions.set(session.id, session);
            return session;
          }),
        retrieve: (key: string) => call(() => sessions.get(key)!),
        expire: (key: string) => call(() => Object.assign(sessions.get(key)!, { status: "expired" })),
      },
    },
    billingPortal: { sessions: { create: ({ customer }: { customer: string }) => call(() => ({ url: `https://portal.test/${customer}` })) } },
    invoices: { createPreview: () => call(() => ({ amount_due: 400, currency: "usd", next_payment_attempt: seconds() + 86_400 })) },
    subscriptions: {
      list: ({ customer }: { customer: string }) => call(() => ({ data: [...subs.values()].filter((s) => s.customer === customer).map((s) => structuredClone(s)) })),
      update: (key: string, params: Stripe.SubscriptionUpdateParams) =>
        call(() => {
          const sub = subs.get(key)!;
          updates.push({ id: key, params });
          if (params.items) sub.items.data[0].quantity = params.items[0].quantity!;
          if (params.pause_collection !== undefined) sub.pause_collection = params.pause_collection ? { behavior: "void" } : null;
          return sub;
        }),
      cancel: (key: string) => call(() => Object.assign(subs.get(key)!, { status: "canceled" })),
    },
  };

  // What a customer does on Stripe's own pages
  const pay = (customer: string) => {
    const session = [...sessions.values()].filter((s) => s.status === "open" && s.params.customer === customer).at(-1);
    if (!session) throw new Error("No open Checkout page");
    session.status = "complete";
    const trialEnd = session.params.subscription_data?.trial_end;
    return addSub(customer, session.params.line_items![0].quantity!, trialEnd);
  };
  const addSub = (customer: string, quantity: number, trialEnd?: number) => {
    const sub: Sub = {
      id: id("sub"),
      customer,
      status: trialEnd ? "trialing" : "active",
      created: seconds() + next,
      cancel_at: null,
      cancel_at_period_end: false,
      pause_collection: null,
      items: { data: [{ id: id("si"), quantity, current_period_end: trialEnd ?? seconds() + 30 * 86_400 }] },
      trial_end: trialEnd,
    };
    subs.set(sub.id, sub);
    return sub;
  };

  return { stripe: stripe as unknown as Stripe, customers, sessions, subs, updates, price, failure, pay, addSub };
}
