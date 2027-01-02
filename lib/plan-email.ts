import { build } from "./invite-email";
import { FREE_UNITS, TRIAL_DAYS, daysLeft } from "./plan-rules";
import { dayAt, type Place } from "./time-zone";

// Emails about signing up and the free trial

const site = (path: string) => new URL(path, process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").toString();

export function buildSignupUrl(token: string): string {
  return `${site("/signup/start")}?token=${token}`;
}

export function buildSignupEmail(url: string, hours: number) {
  return build(
    "Start your PropManager free trial",
    [`Use this link to create your company. You can try everything free for ${TRIAL_DAYS} days, no card needed.`],
    { label: "Create your company", url },
    `The link works once, for ${hours} hours. If you didn't ask for this, you can ignore this email.`
  );
}

// Sent instead, so the page doesn't have to say that the account exists
export function buildAlreadySignedUpEmail() {
  return build(
    "You already have a PropManager account",
    ["Someone asked to start a free trial with this email address, but it already has a PropManager account. To start another company, use a different email address."],
    { label: "Sign in", url: site("/login") },
    "If you didn't ask for this, you can ignore this email. Nothing about your account has changed."
  );
}

export function buildTrialReminder(input: { company: string; trialEndsAt: Date; units: number; now: Date; place: Place }) {
  const { company, trialEndsAt, units, now, place } = input;
  const days = daysLeft(trialEndsAt, now);
  const left = `${days} ${days === 1 ? "day" : "days"}`;
  const day = dayAt(trialEndsAt, place);
  const next =
    units <= FREE_UNITS
      ? `With ${units} ${units === 1 ? "unit" : "units"}, ${company} then moves to the Free plan by itself. Nothing is locked, and you don't need to do anything. Subscribe if you want to have more than ${FREE_UNITS} units.`
      : `${company} has ${units} units, and the Free plan has up to ${FREE_UNITS}. Unless you subscribe or go down to ${FREE_UNITS} units, it becomes read-only: nothing is deleted and your tenants notice no difference, but you can't add or change properties, units, tenants or leases.`;
  return build(`Your PropManager trial ends in ${left}`, [`The free trial of ${company} ends on ${day}.`, next], { label: "See your plan", url: site("/manager/billing") });
}
