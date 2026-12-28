import Stripe from "stripe";
import { FREE_UNITS, type UnitPrice } from "./plan-rules";

// Companies paying for PropManager. Has its own keys, apart from the ones for
// rent (lib/stripe.ts), so it can be in test mode while rent is live.

function settings() {
  const key = process.env.STRIPE_BILLING_SECRET_KEY?.trim();
  const priceId = process.env.STRIPE_BILLING_PRICE_ID?.trim();
  const webhookSecret = process.env.STRIPE_BILLING_WEBHOOK_SECRET?.trim();
  return key && priceId && webhookSecret ? { key, priceId, webhookSecret } : null;
}

export const billingReady = () => settings() !== null;

let client: { key: string; stripe: Stripe } | null = null;

export function getBilling() {
  const found = settings();
  if (!found) return null;
  const { key, priceId, webhookSecret } = found;
  if (client?.key !== key) client = { key, stripe: new Stripe(key, { timeout: 10_000, maxNetworkRetries: 1 }) };
  // Ids from test mode mean nothing in live mode, and the other way round
  return { stripe: client.stripe, priceId, webhookSecret, live: /^(sk|rk)_live_/.test(key) };
}

export type Billing = NonNullable<ReturnType<typeof getBilling>>;

// The price per unit. Refuses one that isn't "the first 3 free, then an amount
// per unit, monthly", so a mistake in Stripe can't charge people wrongly.
export async function getUnitPrice({ stripe, priceId }: Billing): Promise<UnitPrice> {
  const price = await stripe.prices.retrieve(priceId, { expand: ["tiers"] });
  const [free, paid, ...more] = price.tiers ?? [];
  const right =
    price.active &&
    price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === "licensed" &&
    price.tiers_mode === "graduated" &&
    free?.up_to === FREE_UNITS &&
    free.unit_amount === 0 &&
    !free.flat_amount &&
    paid?.up_to === null &&
    !!paid.unit_amount &&
    !paid.flat_amount &&
    more.length === 0;
  if (!right) throw new Error(`Stripe price ${priceId} must be monthly, graduated, units 1-${FREE_UNITS} free, then an amount per unit`);
  return { cents: paid.unit_amount!, currency: price.currency };
}
