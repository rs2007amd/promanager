import { describe, expect, it } from "vitest";
import { buildTrialReminder } from "./plan-email";
import { daysLeft, dueReminder, monthlyCents, nextStatus, trialEnd } from "./plan-rules";

const now = new Date("2027-03-10T14:00:00Z");
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe("nextStatus", () => {
  const next = (more: Partial<Parameters<typeof nextStatus>[0]>) =>
    nextStatus({ status: "TRIAL", trialEndsAt: inDays(-1), subscribed: false, units: 5, now, canSubscribe: true, ...more });

  it("follows the trial, the subscription and the number of units", () => {
    expect(next({ trialEndsAt: inDays(1) })).toBe("TRIAL");
    expect(next({ units: 3 })).toBe("FREE");
    expect(next({ units: 4 })).toBe("READ_ONLY");
    expect(next({ subscribed: true })).toBe("PAID");
    expect(next({ status: "PAID", units: 4 })).toBe("READ_ONLY");
    expect(next({ status: "READ_ONLY", units: 3 })).toBe("FREE");
  });

  it("never touches an internal company, and locks nobody while subscribing isn't possible", () => {
    expect(next({ status: "INTERNAL", units: 500 })).toBe("INTERNAL");
    expect(next({ canSubscribe: false })).toBe("TRIAL");
  });
});

it("charges nothing for the first 3 units, then per unit", () => {
  const price = { cents: 200, currency: "usd" };
  expect([0, 1, 3, 4, 10].map((units) => monthlyCents(price, units))).toEqual([0, 0, 0, 200, 1400]);
});

it("reminds on day 23 and day 28 of 30, and never twice", () => {
  const start = now;
  const plan = { trialEndsAt: trialEnd(start), firstReminderAt: null as Date | null, secondReminderAt: null as Date | null };
  const on = (day: number) => dueReminder(plan, inDays(day));
  expect([1, 22, 23, 27, 28, 29, 30].map(on)).toEqual([null, null, "first", "first", "second", "second", null]);
  plan.firstReminderAt = inDays(23);
  expect([24, 27, 28].map(on)).toEqual([null, null, "second"]);
  plan.secondReminderAt = inDays(28);
  expect([28, 29].map(on)).toEqual([null, null]);
  expect(daysLeft(plan.trialEndsAt, inDays(23))).toBe(7);
});

it("says in the reminder what will happen, by the number of units", () => {
  const mail = (units: number) => buildTrialReminder({ company: "A <b>& Co", trialEndsAt: inDays(7), units, now, place: { state: "NY", zip: "10001" } });
  expect(mail(3).subject).toContain("7 days");
  expect(mail(3).text).toContain("moves to the Free plan");
  expect(mail(4).text).toContain("read-only");
  expect(mail(4).html).not.toContain("A <b>");
});
