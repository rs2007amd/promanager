import Stripe from "stripe";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/stripe-billing/route";
import { POST as rentPOST } from "@/app/api/webhooks/stripe/route";

const { handleBillingEvent, handleCheckoutPaid } = vi.hoisted(() => ({ handleBillingEvent: vi.fn(), handleCheckoutPaid: vi.fn() }));
vi.mock("@/lib/billing", () => ({ handleBillingEvent }));
vi.mock("@/lib/stripe-webhook", () => ({ handleCheckoutPaid }));

const event = (type: string, object: object) => JSON.stringify({ id: "evt_1", object: "event", type, livemode: false, data: { object } });
const request = (body: string, secret: string) =>
  new Request("http://x.test", { method: "POST", body, headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) } });

beforeEach(() => {
  vi.stubEnv("STRIPE_BILLING_SECRET_KEY", "sk_test_billing");
  vi.stubEnv("STRIPE_BILLING_PRICE_ID", "price_1");
  vi.stubEnv("STRIPE_BILLING_WEBHOOK_SECRET", "whsec_billing");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_rent");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_rent");
  handleBillingEvent.mockReset();
  handleCheckoutPaid.mockReset();
});
afterAll(() => void vi.unstubAllEnvs());

it("only believes messages signed for this webhook", async () => {
  const body = event("customer.subscription.updated", { customer: "cus_1" });
  expect((await POST(request(body, "whsec_rent"))).status).toBe(400);
  expect((await POST(new Request("http://x.test", { method: "POST", body }))).status).toBe(400);
  expect(handleBillingEvent).not.toHaveBeenCalled();
  expect((await POST(request(body, "whsec_billing"))).status).toBe(200);
  expect(handleBillingEvent).toHaveBeenCalledTimes(1);
});

it("lets Stripe try again after a problem, and says when billing isn't set up", async () => {
  const body = event("customer.subscription.updated", {});
  handleBillingEvent.mockRejectedValueOnce(new Error("offline"));
  await expect(POST(request(body, "whsec_billing"))).rejects.toThrow("offline");
  vi.stubEnv("STRIPE_BILLING_PRICE_ID", "");
  expect((await POST(request(body, "whsec_billing"))).status).toBe(503);
});

it("doesn't take a subscription for a rent payment", async () => {
  const paid = (mode: string) => request(event("checkout.session.completed", { id: "cs_1", mode, payment_status: "paid" }), "whsec_rent");
  expect((await rentPOST(paid("subscription"))).status).toBe(200);
  expect(handleCheckoutPaid).not.toHaveBeenCalled();
  expect((await rentPOST(paid("payment"))).status).toBe(200);
  expect(handleCheckoutPaid).toHaveBeenCalledTimes(1);
});
