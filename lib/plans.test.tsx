import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { changeTrial } from "@/app/admin/companies/actions";
import CompaniesPage from "@/app/admin/companies/page";
import CompanyTeamPage from "@/app/admin/companies/[id]/page";
import HistoryPage from "@/app/admin/history/page";
import { manageBilling, subscribe } from "@/app/manager/billing/actions";
import BillingPage from "@/app/manager/billing/page";
import { archive, createUnit, deleteUnit, restoreUnit } from "@/app/manager/properties/actions";
import PropertyPage from "@/app/manager/properties/[id]/page";
import UnitPage from "@/app/manager/properties/[id]/units/[unitId]/page";
import NewPropertyPage from "@/app/manager/properties/new/page";
import PropertiesPage from "@/app/manager/properties/page";
import { createLease } from "@/app/manager/leases/actions";
import NewLeasePage from "@/app/manager/leases/new/page";
import LeasesPage from "@/app/manager/leases/page";
import ManagerDashboard from "@/app/manager/page";
import TeamPage from "@/app/manager/team/page";
import TenantPage from "@/app/manager/tenants/[id]/page";
import NewTenantPage from "@/app/manager/tenants/new/page";
import TenantsPage from "@/app/manager/tenants/page";
import { PlanNotice } from "@/components/plan-notice";
import { getUnitPrice } from "./billing-stripe";
import { handleBillingEvent, syncBilling } from "./billing";
import { addCompany, changeCompany, setCompanyDisabled } from "./companies";
import { fakeStripe } from "./fake-stripe";
import { currentPlan, isReadOnly } from "./plans";
import { prisma } from "./prisma";
import { runPlans } from "./run-plans";
import { todayAt } from "./time-zone";
import { toDateInput } from "./visits";

const { signedIn, sendEmail, billing, later } = vi.hoisted(() => ({
  signedIn: { id: "", role: "MANAGER", name: "Pat" },
  sendEmail: vi.fn(),
  billing: { ready: true, live: false, stripe: null as unknown },
  later: [] as (() => Promise<void>)[],
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }), signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("./email", () => ({ sendEmail }));
vi.mock("./billing-stripe", async (original) => ({
  ...(await original<typeof import("./billing-stripe")>()),
  billingReady: () => billing.ready,
  getBilling: () => (billing.ready ? { stripe: billing.stripe, priceId: "price_test", webhookSecret: "whsec_test", live: billing.live } : null),
}));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const show = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("plans and billing (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const DAY = 86_400_000;
  const inDays = (days: number) => new Date(Date.now() + days * DAY);
  let next = 0;
  let fake: ReturnType<typeof fakeStripe>;
  let admin: { id: string; email: string | null };

  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });
  const addUser = (role: "ADMIN" | "MANAGER" | "TENANT", companyId: string | null) =>
    prisma.user.create({ data: { name: "Pat", email: `u${next++}@${tag}.test`, passwordHash: "x", role, companyId } });

  // Added the way an admin does, so with a trial
  async function build(units: number) {
    const name = `Plan${next++} ${tag}`;
    expect(await addCompany(admin.id, name)).toBe("ok");
    const { id } = await prisma.company.findUniqueOrThrow({ where: { name } });
    const owner = await addUser("MANAGER", id);
    await prisma.company.update({ where: { id }, data: { ownerId: owner.id } });
    const property = await prisma.property.create({
      data: {
        name: `Home ${tag}`, address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House", companyId: id,
        units: { create: Array.from({ length: units }, (_, i) => ({ unitNumber: `${i + 1}`, bedrooms: 1, bathrooms: 1, monthlyRent: 900 })) },
      },
      include: { units: { orderBy: { unitNumber: "asc" } } },
    });
    as(owner.id);
    return { id, name, owner, property, units: property.units };
  }
  type World = Awaited<ReturnType<typeof build>>;

  const planOf = (w: World) => prisma.companyPlan.findUniqueOrThrow({ where: { companyId: w.id } });
  const status = async (w: World) => (await planOf(w)).status;
  const daily = (w: World, now = new Date()) => runPlans(now, { id: w.id });
  const events = async (w: World) =>
    (await prisma.companyEvent.findMany({ where: { companyId: w.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((e) => e.action);
  const endTrial = async (w: World) => {
    await prisma.companyPlan.update({ where: { companyId: w.id }, data: { trialEndsAt: inDays(-1) } });
    return daily(w);
  };
  const newUnit = (w: World, unitNumber = `new${next++}`) => {
    as(w.owner.id);
    return createUnit(w.property.id, {}, form({ unitNumber, bedrooms: "1", bathrooms: "1", monthlyRent: "900" }));
  };
  const flush = async () => {
    for (const work of later.splice(0)) await work();
  };
  const go = async (action: Promise<unknown>) =>
    action.then(
      (state) => state as { error?: string },
      (error: Error) => ({ to: error.message.replace("redirect ", "") })
    );
  const event = (w: World, type: string, object: Record<string, unknown> = {}) =>
    planOf(w).then((plan) => handleBillingEvent({ type, livemode: false, data: { object: { customer: plan.stripeCustomerId, ...object } } } as unknown as Stripe.Event));
  // Through Stripe's page and back
  const subscribed = async (w: World) => {
    as(w.owner.id);
    expect(await go(subscribe({}))).toMatchObject({ to: expect.stringContaining("https://checkout.test/") });
    const sub = fake.pay((await planOf(w)).stripeCustomerId!);
    await event(w, "customer.subscription.created");
    return fake.subs.get(sub.id)!;
  };

  beforeAll(async () => {
    admin = await prisma.user.create({ data: { name: "Admin", email: `admin@${tag}.test`, passwordHash: "x", role: "ADMIN" } });
  });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake = fakeStripe();
    Object.assign(billing, { ready: true, live: false, stripe: fake.stripe });
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    later.length = 0;
  });
  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { lease: { unit: { property: { company: { name: { endsWith: tag } } } } } } });
    await prisma.lease.deleteMany({ where: { unit: { property: { company: { name: { endsWith: tag } } } } } });
    await prisma.property.deleteMany({ where: { company: { name: { endsWith: tag } } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("starts a 30-day trial with no limit on units", async () => {
    const w = await build(5);
    const plan = await planOf(w);
    expect(plan.status).toBe("TRIAL");
    expect(Math.round((plan.trialEndsAt!.getTime() - Date.now()) / DAY)).toBe(30);
    expect(await events(w)).toEqual(["CREATED", "TRIAL_STARTED"]);
    expect(await newUnit(w)).toEqual({ ok: true });
    await daily(w, inDays(29));
    expect(await status(w)).toBe("TRIAL");
  });

  it("sends the owner a reminder on day 23 and day 28, each once", async () => {
    const w = await build(4);
    // The daily job, a little later each day than the trial began
    for (let day = 0; day < 30; day++) await daily(w, inDays(day + 0.1));
    expect(sendEmail.mock.calls.map(([m]) => [m.to, m.subject])).toEqual([
      [w.owner.email, expect.stringContaining("7 days")],
      [w.owner.email, expect.stringContaining("2 days")],
    ]);
  });

  it("tries a failed reminder again, sends one for two runs at once, and none to subscribers", async () => {
    const w = await build(4);
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await daily(w, inDays(24))).toMatchObject({ failed: 1, reminders: 0 });
    sendEmail.mockClear();
    await Promise.all([daily(w, inDays(25)), daily(w, inDays(25))]);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await subscribed(w);
    sendEmail.mockClear();
    await daily(w, inDays(28.5));
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("moves to Free when the trial ends with 3 units", async () => {
    const w = await build(3);
    await endTrial(w);
    expect(await status(w)).toBe("FREE");
    expect(await isReadOnly(w.id)).toBe(false);
    expect((await events(w)).slice(2).sort()).toEqual(["PLAN_CHANGED", "TRIAL_ENDED"]);
    await daily(w);
    expect(await events(w)).toHaveLength(4);
  });

  it("becomes read-only when the trial ends with 4 units, also before the daily job comes by", async () => {
    const w = await build(4);
    await prisma.companyPlan.update({ where: { companyId: w.id }, data: { trialEndsAt: inDays(-0.01) } });
    expect((await newUnit(w)).error).toContain("read-only");
    expect(await isReadOnly(w.id)).toBe(true);
    expect(await status(w)).toBe("READ_ONLY");
    expect((await events(w)).slice(2).sort()).toEqual(["READ_ONLY_ON", "TRIAL_ENDED"]);
    // Nothing is gone
    expect(await prisma.unit.count({ where: { propertyId: w.property.id } })).toBe(4);
    expect(renderToStaticMarkup(<PlanNotice plan={await planOf(w)} isOwner />)).toContain("read-only");
  });

  it("ends read-only at 3 units, by deleting or archiving one", async () => {
    const [w, v] = [await build(4), await build(4)];
    await endTrial(w);
    await endTrial(v);
    as(w.owner.id);
    expect(await go(deleteUnit(w.property.id, w.units[0].id, {}))).toHaveProperty("to");
    expect(await status(w)).toBe("FREE");
    expect((await events(w)).at(-1)).toBe("READ_ONLY_OFF");
    as(v.owner.id);
    expect(await go(archive(v.property.id, v.units[0].id, {}))).toHaveProperty("to");
    expect(await status(v)).toBe("FREE");
    // Restoring it would be a 4th unit again
    expect(await restoreUnit(v.property.id, v.units[0].id, {})).toMatchObject({ upgrade: { isOwner: true } });
  });

  it("offers to upgrade for a 4th unit on the Free plan, instead of an error", async () => {
    const w = await build(2);
    await endTrial(w);
    expect(await newUnit(w)).toEqual({ ok: true });
    const answer = await newUnit(w, "4th");
    expect(answer).toMatchObject({ upgrade: { isOwner: true, text: expect.stringContaining("up to 3 units") }, values: { unitNumber: "4th" } });
    expect(answer.error).toBeUndefined();
    const manager = await addUser("MANAGER", w.id);
    as(manager.id);
    expect(await createUnit(w.property.id, {}, form({ unitNumber: "9", bedrooms: "1", bathrooms: "1", monthlyRent: "900" }))).toMatchObject({ upgrade: { isOwner: false } });
    expect(await prisma.unit.count({ where: { propertyId: w.property.id } })).toBe(3);
  });

  // What someone can click: buttons that aren't disabled, themselves or by the
  // fieldset around them, and links to a page for adding something
  const usable = (html: string) => {
    const found: string[] = [];
    const fieldsets: boolean[] = [];
    for (const [, fieldset, tag, attributes, label = ""] of html.matchAll(/<(?:(\/?fieldset)|(button|a))\b([^>]*)>(?:(?<=<(?:button|a)\b[^>]*>)([^]*?)<\/\2>)?/g)) {
      const off = / disabled=/.test(attributes);
      if (fieldset === "fieldset") fieldsets.push(off);
      else if (fieldset) fieldsets.pop();
      else if (tag === "a" ? /\/new"/.test(attributes) : !off && !fieldsets.includes(true)) found.push(label.replace(/<[^>]+>/g, "").trim());
    }
    return found;
  };

  it("turns off what can't be saved, and nothing else", async () => {
    const w = await build(4);
    const manager = await addUser("MANAGER", w.id);
    const tenant = await prisma.tenant.create({ data: { user: { create: { name: "T", email: `t${next++}@${tag}.test`, passwordHash: "x", role: "TENANT", companyId: w.id } } } });
    await prisma.invitation.create({ data: { companyId: w.id, email: `i${next++}@${tag}.test`, tokenHash: randomUUID(), invitedById: w.owner.id, allProperties: true, expiresAt: inDays(5) } });
    await prisma.property.update({ where: { id: w.property.id }, data: { units: { create: { unitNumber: "old", bedrooms: 1, bathrooms: 1, monthlyRent: 900, archived: { create: {} } } } } });
    const old = await prisma.unit.findFirstOrThrow({ where: { propertyId: w.property.id, unitNumber: "old" } });
    const property = () => show(PropertyPage({ params: Promise.resolve({ id: w.property.id }) }));
    const unit = (unitId: string) => show(UnitPage({ params: Promise.resolve({ id: w.property.id, unitId }) }));
    const look = async () => {
      as(admin.id, "ADMIN");
      const byAdmin = await show(CompanyTeamPage({ params: Promise.resolve({ id: w.id }) }));
      as(w.owner.id);
      const pages = {
        dashboard: await show(ManagerDashboard()),
        properties: await show(PropertiesPage()),
        newProperty: await show(NewPropertyPage()),
        property: await property(),
        unit: await unit(w.units[0].id),
        archivedUnit: await unit(old.id),
        tenants: await show(TenantsPage()),
        newTenant: await show(NewTenantPage({ searchParams: Promise.resolve({}) })),
        tenant: await show(TenantPage({ params: Promise.resolve({ id: tenant.id }) })),
        leases: await show(LeasesPage()),
        newLease: await show(NewLeasePage({ searchParams: Promise.resolve({}) })),
        team: await show(TeamPage()),
        byAdmin,
      };
      const found = Object.fromEntries(Object.entries(pages).map(([name, html]) => [name, usable(html)]));
      // The last one on the team pages, and never locked
      for (const page of ["team", "byAdmin"]) expect(found[page].pop()).toBe("Save contact email");
      return found;
    };
    const team = ["Remove", "Send again", "Cancel", "Send invitation"];
    const everything = {
      dashboard: ["New lease"],
      properties: ["Add property"],
      newProperty: ["Create property"],
      property: ["Add unit", "Restore", "Save changes", "Share property", "Delete property"],
      unit: ["Save changes", "Archive unit", "Delete unit"],
      archivedUnit: ["Save changes", "Restore unit", "Delete unit"],
      tenants: ["Add tenant"],
      newTenant: ["Send invitation"],
      tenant: ["Save changes", "Send invitation", "Reset password", "Delete tenant"],
      leases: ["New lease"],
      newLease: ["Create lease"],
      team,
      byAdmin: team,
    };
    // Sharing needs a manager who doesn't have the property yet
    await prisma.managerLimit.create({ data: { userId: manager.id } });
    expect(await look()).toEqual(everything);

    await endTrial(w);
    expect(await status(w)).toBe("READ_ONLY");
    expect(await look()).toEqual({
      ...Object.fromEntries(Object.keys(everything).map((name) => [name, []])),
      property: ["Delete property"],
      unit: ["Archive unit", "Delete unit"],
      archivedUnit: ["Delete unit"],
      tenant: ["Reset password", "Delete tenant"],
      team: ["Remove", "Cancel"],
      byAdmin: ["Remove", "Cancel"],
    });
    expect(await property()).not.toContain("Add a unit");

    // At the limit of the Free plan only units can't be added
    as(w.owner.id);
    await go(deleteUnit(w.property.id, w.units[0].id, {}));
    expect(await status(w)).toBe("FREE");
    w.units.shift();
    const full = { ...everything, property: everything.property.slice(2), archivedUnit: ["Save changes", "Delete unit"] };
    expect(await look()).toEqual(full);
    expect(await property()).toContain('href="/manager/billing"');

    // With room again, everything is back
    await go(deleteUnit(w.property.id, w.units[0].id, {}));
    w.units.shift();
    expect(await look()).toEqual(everything);
  });

  it("lets only one of two units added at once be the 3rd", async () => {
    const w = await build(2);
    await endTrial(w);
    const results = await Promise.all([1, 2, 3, 4].map((n) => newUnit(w, `x${n}`)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.unit.count({ where: { propertyId: w.property.id } })).toBe(3);
  });

  it("archives only units without a lease, and doesn't lease archived ones", async () => {
    const w = await build(2);
    const tenant = await prisma.tenant.create({ data: { user: { create: { name: "T", email: `t${next++}@${tag}.test`, passwordHash: "x", role: "TENANT", companyId: w.id } } } });
    const lease = (unitId: string) =>
      createLease({}, form({ tenantId: tenant.id, unitId, startDate: inDays(0).toISOString().slice(0, 10), endDate: inDays(300).toISOString().slice(0, 10), rentAmount: "900", securityDeposit: "0", dueDay: "1" }));
    expect(await go(archive(w.property.id, w.units[0].id, {}))).toHaveProperty("to");
    expect(await lease(w.units[0].id)).toMatchObject({ error: expect.stringContaining("archived") });
    expect(await go(lease(w.units[1].id))).toHaveProperty("to");
    expect(await archive(w.property.id, w.units[1].id, {})).toMatchObject({ error: expect.stringContaining("active lease") });
    const other = await build(1);
    expect(await archive(w.property.id, w.units[1].id, {})).toMatchObject({ error: "Unit not found." });
    as(w.owner.id);
    expect(await archive(other.property.id, other.units[0].id, {})).toMatchObject({ error: "Unit not found." });
  });

  it("upgrades: read-only ends, and nothing is charged before a trial ends", async () => {
    const w = await build(5);
    await endTrial(w);
    const sub = await subscribed(w);
    expect(sub.items.data[0].quantity).toBe(5);
    expect(sub.trial_end).toBeUndefined();
    expect(await status(w)).toBe("PAID");
    expect((await events(w)).at(-1)).toBe("READ_ONLY_OFF");
    expect(await newUnit(w)).toEqual({ ok: true });

    const early = await build(5);
    const trialEndsAt = (await planOf(early)).trialEndsAt!;
    expect((await subscribed(early)).trial_end).toBe(Math.ceil(trialEndsAt.getTime() / 1000));
    expect(await status(early)).toBe("PAID");
    // Stripe needs 48 hours
    const late = await build(5);
    await prisma.companyPlan.update({ where: { companyId: late.id }, data: { trialEndsAt: inDays(0.5) } });
    expect((await subscribed(late)).trial_end! * 1000).toBeGreaterThan(Date.now() + 2 * DAY);
  });

  it("keeps the number of units at Stripe up to date, also after Stripe was down", async () => {
    const w = await build(4);
    const sub = await subscribed(w);
    const quantity = () => sub.items.data[0].quantity;
    await newUnit(w);
    await flush();
    expect(quantity()).toBe(5);
    expect(fake.updates.at(-1)?.params.proration_behavior).toBe("create_prorations");
    as(w.owner.id);
    await go(deleteUnit(w.property.id, w.units[0].id, {}));
    await go(archive(w.property.id, w.units[1].id, {}));
    await flush();
    expect(quantity()).toBe(3);

    fake.failure.on = true;
    expect(await newUnit(w)).toEqual({ ok: true });
    await flush();
    expect(await daily(w)).toMatchObject({ failed: 1 });
    expect(quantity()).toBe(3);
    fake.failure.on = false;
    await daily(w);
    expect(quantity()).toBe(4);
    const before = fake.updates.length;
    await syncBilling(w.id);
    expect(fake.updates).toHaveLength(before);
  });

  it("cancelling: Paid until the end of the period, then Free or read-only by units", async () => {
    for (const [units, after] of [[3, "FREE"], [4, "READ_ONLY"]] as const) {
      const w = await build(units);
      await endTrial(w);
      const sub = await subscribed(w);
      sub.cancel_at_period_end = true;
      await event(w, "customer.subscription.updated");
      expect(await status(w)).toBe("PAID");
      expect((await planOf(w)).cancelAt).not.toBeNull();
      expect((await events(w)).at(-1)).toBe("CANCEL_PLANNED");
      expect(await show(BillingPage({ searchParams: Promise.resolve({}) }))).toContain("Your subscription ends");

      sub.cancel_at_period_end = false;
      await event(w, "customer.subscription.updated");
      expect((await events(w)).at(-1)).toBe("CANCEL_UNDONE");

      sub.status = "canceled";
      await event(w, "customer.subscription.deleted");
      expect(await status(w)).toBe(after);
      // And they can come back
      await subscribed(w);
      expect(await status(w)).toBe("PAID");
    }
  });

  it("cancelling during the trial leaves the rest of the trial", async () => {
    const w = await build(5);
    (await subscribed(w)).status = "canceled";
    await event(w, "customer.subscription.deleted");
    expect(await status(w)).toBe("TRIAL");
  });

  it("keeps access while a failed payment is retried, and records it once", async () => {
    const w = await build(5);
    await endTrial(w);
    const sub = await subscribed(w);
    sub.status = "past_due";
    const invoice = { id: "in_1", attempt_count: 1, amount_due: 400, currency: "usd" };
    for (let i = 0; i < 3; i++) await event(w, "invoice.payment_failed", invoice);
    expect(await status(w)).toBe("PAID");
    expect((await events(w)).filter((a) => a === "PAYMENT_FAILED")).toHaveLength(1);
    sub.status = "canceled";
    await event(w, "customer.subscription.deleted");
    expect(await status(w)).toBe("READ_ONLY");
  });

  it("isn't confused by old events, other customers or the other mode", async () => {
    const w = await build(5);
    await endTrial(w);
    await subscribed(w);
    const before = await events(w);
    // "Deleted" arrives, but Stripe says the subscription is active
    for (const type of ["customer.subscription.deleted", "customer.subscription.created", "invoice.paid"]) await event(w, type);
    expect(await status(w)).toBe("PAID");
    expect(await events(w)).toEqual(before);
    const other = (more: object) => handleBillingEvent({ type: "customer.subscription.deleted", livemode: false, data: { object: { customer: "cus_other" } }, ...more } as unknown as Stripe.Event);
    expect(await other({})).toBe("ignored");
    expect(await other({ livemode: true, data: { object: { customer: (await planOf(w)).stripeCustomerId } } })).toBe("ignored");
  });

  it("never leaves a company with two subscriptions", async () => {
    const w = await build(5);
    const both = await Promise.all([go(subscribe({})), go(subscribe({}))]);
    expect(both.every((r) => "to" in r)).toBe(true);
    expect(fake.customers.size).toBe(1);
    expect([...fake.sessions.values()].filter((s) => s.status === "open")).toHaveLength(1);
    const customer = (await planOf(w)).stripeCustomerId!;
    const first = fake.pay(customer);
    const second = fake.addSub(customer, 5);
    await event(w, "customer.subscription.created");
    expect([fake.subs.get(first.id)!.status, fake.subs.get(second.id)!.status]).toEqual(["trialing", "canceled"]);
    expect(await go(subscribe({}))).toMatchObject({ error: expect.stringContaining("already subscribed") });
  });

  it("pauses billing while a company is disabled", async () => {
    const w = await build(5);
    const sub = await subscribed(w);
    await setCompanyDisabled({ actorId: admin.id, id: w.id, disabled: true });
    expect(sub.pause_collection).toEqual({ behavior: "void" });
    await setCompanyDisabled({ actorId: admin.id, id: w.id, disabled: false });
    expect(sub.pause_collection).toBeNull();
  });

  it("sends invoices to the new owner", async () => {
    const w = await build(1);
    await subscribed(w);
    const heir = await addUser("MANAGER", w.id);
    await changeCompany({ actorId: admin.id, id: w.id, name: w.name, ownerId: heir.id });
    expect(fake.customers.get((await planOf(w)).stripeCustomerId!)).toMatchObject({ email: heir.email });
  });

  it("only lets the owner see and change billing", async () => {
    const w = await build(5);
    const page = (updated?: string) => show(BillingPage({ searchParams: Promise.resolve({ updated }) }));
    const html = await page();
    for (const text of ["Free trial", "Trial days left", "30", "$4.00 a month", "Test mode"]) expect(html).toContain(text);
    expect(await go(manageBilling({}))).toMatchObject({ error: expect.stringContaining("nothing to manage") });

    // Back from Stripe before its message arrived
    await go(subscribe({}));
    fake.pay((await planOf(w)).stripeCustomerId!);
    const paid = await page("1");
    expect(paid).toContain("Paid");
    expect(paid).toContain("$4.00");
    expect(await go(manageBilling({}))).toMatchObject({ to: expect.stringContaining("https://portal.test/") });

    as((await addUser("MANAGER", w.id)).id);
    await expect(page()).rejects.toThrow("404");
    for (const action of [subscribe, manageBilling]) expect(await go(action({}))).toMatchObject({ error: expect.stringContaining("Only the company's owner") });
    as((await addUser("TENANT", w.id)).id, "TENANT");
    for (const action of [subscribe, manageBilling]) expect(await go(action({}))).toEqual({ to: "Forbidden" });

    // The page still works without Stripe
    as(w.owner.id);
    fake.failure.on = true;
    expect(await page("1")).toContain("Unknown");
  });

  it("refuses a price that isn't first 3 free, then per unit", async () => {
    const check = () => getUnitPrice({ stripe: fake.stripe, priceId: "price_test", webhookSecret: "", live: false });
    expect(await check()).toEqual({ cents: 200, currency: "usd" });
    fake.price.tiers_mode = "volume";
    await expect(check()).rejects.toThrow("graduated");
    fake.price.tiers_mode = "graduated";
    fake.price.tiers[0].up_to = 5;
    await expect(check()).rejects.toThrow("graduated");
    await build(5);
    expect(await go(subscribe({}))).toHaveProperty("error");
    expect(fake.sessions.size).toBe(0);
  });

  it("holds nobody to a limit until billing is set up", async () => {
    billing.ready = false;
    const [big, small] = [await build(5), await build(3)];
    await endTrial(big);
    await endTrial(small);
    expect([await isReadOnly(big.id), await status(small)]).toEqual([false, "FREE"]);
    expect(await newUnit(big)).toEqual({ ok: true });
    expect(await newUnit(small)).toEqual({ ok: true });
  });

  it("never limits, bills or changes an internal company, like ProHome", async () => {
    const w = await build(0);
    await prisma.companyPlan.delete({ where: { companyId: w.id } });
    await prisma.companyPlan.create({ data: { companyId: w.id, status: "INTERNAL" } });
    for (let i = 0; i < 6; i++) expect(await newUnit(w)).toEqual({ ok: true });
    await daily(w, inDays(1000));
    expect((await currentPlan(w.id, inDays(1000)))?.status).toBe("INTERNAL");
    expect(await isReadOnly(w.id)).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await go(subscribe({}))).toMatchObject({ error: expect.stringContaining("never billed") });
    expect(fake.customers.size).toBe(0);
    const html = await show(BillingPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Never billed, no limits");
    expect(html).not.toContain("Subscribe");
    as(admin.id, "ADMIN");
    expect(await changeTrial(w.id, {}, form({ trialEndsAt: new Date().toISOString().slice(0, 10) }))).toMatchObject({ error: expect.stringContaining("internal") });

    // The database refuses it too, whatever the app does
    const change = (data: object) => prisma.companyPlan.update({ where: { companyId: w.id }, data });
    for (const data of [{ status: "FREE" }, { status: "READ_ONLY" }, { stripeCustomerId: "cus_x" }]) await expect(change(data)).rejects.toThrow();
    await expect(prisma.companyPlan.delete({ where: { companyId: w.id } })).rejects.toThrow();
    const other = await build(0);
    await expect(prisma.companyPlan.update({ where: { companyId: other.id }, data: { status: "INTERNAL", trialEndsAt: null } })).rejects.toThrow();
  });

  it("lets admins move the end of a trial, and shows it all in the history", async () => {
    const w = await build(4);
    const change = (trialEndsAt: string) => changeTrial(w.id, {}, form({ trialEndsAt }));
    // Days at the company, in Alabama
    const day = (days: number) => toDateInput(todayAt(w.property, inDays(days)));
    await expect(change(day(0))).rejects.toThrow("Forbidden");
    as(admin.id, "ADMIN");
    for (const bad of ["", "soon", day(-5), day(500)]) expect(await change(bad)).toHaveProperty("error");
    expect(await change(day(0))).toMatchObject({ ok: true });
    expect(await status(w)).toBe("READ_ONLY");
    expect(await change(day(10))).toMatchObject({ ok: true });
    expect(await status(w)).toBe("TRIAL");
    const ends = (await planOf(w)).trialEndsAt!;
    expect(ends.toLocaleTimeString("en-US", { timeZone: "America/Chicago" })).toBe("12:00:00 AM");
    expect(await show(CompaniesPage())).toContain(`value="${day(10)}"`);
    await endTrial(w);
    const html = await show(HistoryPage());
    // In the browser it becomes the day where the viewer is
    expect(html).toContain(`Trial: Ends <time dateTime="${ends.toISOString()}">`);
    for (const text of ["started the free trial of", "changed the end of the free trial of", "ended the free trial of", "made read-only:", w.name]) expect(html).toContain(text);
    await subscribed(w);
    as(admin.id, "ADMIN");
    expect(await change(day(5))).toMatchObject({ error: expect.stringContaining("subscribed") });
  });
});
