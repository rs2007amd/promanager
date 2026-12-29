import type { PlanStatus } from "./generated/prisma/enums";

// The rules of the plans, without a database or Stripe

export const FREE_UNITS = 3;
export const TRIAL_DAYS = 30;
const DAY_MS = 86_400_000;

export const planNames: Record<PlanStatus, string> = {
  INTERNAL: "Internal",
  TRIAL: "Free trial",
  FREE: "Free",
  PAID: "Paid",
  READ_ONLY: "Read-only",
};

export const trialEnd = (from = new Date()) => new Date(from.getTime() + TRIAL_DAYS * DAY_MS);

// While Stripe retries a failed payment ("past_due") they keep what they have
export const isSubscribed = (status: string | null | undefined) => ["active", "trialing", "past_due"].includes(status ?? "");

export function nextStatus(input: {
  status: PlanStatus;
  trialEndsAt: Date | null;
  subscribed: boolean;
  units: number;
  now: Date;
  // Nobody loses anything while there is no way to subscribe
  canSubscribe: boolean;
}): PlanStatus {
  const { status, trialEndsAt, subscribed, units, now, canSubscribe } = input;
  if (status === "INTERNAL") return "INTERNAL";
  if (subscribed) return "PAID";
  if (trialEndsAt && trialEndsAt > now) return "TRIAL";
  if (units <= FREE_UNITS) return "FREE";
  return canSubscribe ? "READ_ONLY" : status;
}

export function daysLeft(end: Date, now = new Date()): number {
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}

// On day 23 and day 28 of 30, so 7 and 2 days before the end. Counted from the
// end, because an admin can move it. A late second one replaces the first.
export function dueReminder(
  plan: { trialEndsAt: Date | null; firstReminderAt: Date | null; secondReminderAt: Date | null },
  now: Date
): "first" | "second" | null {
  if (!plan.trialEndsAt || plan.trialEndsAt <= now || plan.secondReminderAt) return null;
  const left = plan.trialEndsAt.getTime() - now.getTime();
  if (left <= 2 * DAY_MS) return "second";
  return left <= 7 * DAY_MS && !plan.firstReminderAt ? "first" : null;
}

export const UNIT_LIMIT = `The Free plan has up to ${FREE_UNITS} units. On the Paid plan the first ${FREE_UNITS} stay free, and you pay only for the ones after that.`;

// What Stripe charges for each unit after the free ones, in cents
export type UnitPrice = { cents: number; currency: string };

export function monthlyCents(price: UnitPrice, units: number): number {
  return Math.max(0, units - FREE_UNITS) * price.cents;
}

export function formatMoney(cents: number, currency = "usd"): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency });
}
