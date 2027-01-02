import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addManager, changeProperties } from "@/app/admin/accounts/actions";
import { changeCompanyStatus, createCompany, updateCompany } from "@/app/admin/companies/actions";
import CompaniesPage from "@/app/admin/companies/page";
import HistoryPage from "@/app/admin/history/page";
import { changeCreator } from "@/app/admin/properties/actions";
import { GET as getPhoto } from "@/app/api/photos/[id]/route";
import { POST as rentWebhook } from "@/app/api/webhooks/stripe/route";
import { addCharge, cancelCharge, createLease, endLease, markPaymentPaid } from "@/app/manager/leases/actions";
import LeasePage from "@/app/manager/leases/[id]/page";
import LeaseFormPage from "@/app/manager/leases/new/page";
import LeasesPage from "@/app/manager/leases/page";
import { completeRequest } from "@/app/manager/maintenance/actions";
import ManagerMaintenance from "@/app/manager/maintenance/page";
import ManagerDashboard from "@/app/manager/page";
import {
  createProperty,
  createUnit,
  deleteProperty,
  deleteUnit,
  removeManagerFromProperty,
  sharePropertyWithManager,
  updateProperty,
  updateUnit,
} from "@/app/manager/properties/actions";
import PropertyPage from "@/app/manager/properties/[id]/page";
import EditUnitPage from "@/app/manager/properties/[id]/units/[unitId]/page";
import PropertiesPage from "@/app/manager/properties/page";
import { createTenant, deleteTenant, resetTenantPassword, updateTenant } from "@/app/manager/tenants/actions";
import TenantPage from "@/app/manager/tenants/[id]/page";
import TenantsPage from "@/app/manager/tenants/page";
import { createRentCheckout } from "@/app/tenant/actions";
import { submitMaintenanceRequest } from "@/app/tenant/maintenance/actions";
import TenantMaintenance from "@/app/tenant/maintenance/page";
import TenantHome from "@/app/tenant/page";
import TenantPayments from "@/app/tenant/payments/page";
import { checkSession, isDisabled } from "./accounts";
import { canBeUnused } from "./disable-unused";
import { expireLeases } from "./expire-leases";
import { generateRent } from "./generate-rent";
import { monthStart } from "./dates";
import { prisma } from "./prisma";
import { todayAt } from "./time-zone";
import { getManagerProperties, getPropertyManagers } from "./property-access";
import { sendReminders } from "./send-reminders";

const { signedIn, blob, checkout, closeCheckout, retrieveSession, listSessions, sendEmail, refund } = vi.hoisted(() => ({
  signedIn: { id: "", role: "MANAGER", name: "Pat" },
  blob: { get: vi.fn(), put: vi.fn() },
  checkout: vi.fn(),
  closeCheckout: vi.fn(),
  retrieveSession: vi.fn(),
  listSessions: vi.fn(),
  sendEmail: vi.fn(),
  refund: vi.fn(async () => ({ id: `re_${Math.random()}`, amount: 50000, reason: "duplicate" })),
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }) }));
const NewLeasePage = () => LeaseFormPage({ searchParams: Promise.resolve({}) });
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("@vercel/blob", () => blob);
vi.mock("./stripe", () => ({
  getStripe: () => ({
    checkout: { sessions: { create: checkout, retrieve: retrieveSession, list: listSessions } },
    paymentIntents: { retrieve: async () => ({ payment_method: { type: "us_bank_account" } }) },
    refunds: { create: refund },
    webhooks: { constructEvent: (body: string) => JSON.parse(body) },
  }),
  closeCheckoutSession: closeCheckout,
}));
vi.mock("./email", () => ({ sendEmail }));

const form = (values: Record<string, string | string[] | File>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const v of [value].flat()) data.append(key, v);
  return data;
};

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("two companies (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const day = 24 * 60 * 60_000;
  const now = new Date();
  const dateIn = (days: number) => new Date(Date.now() + days * day).toISOString().slice(0, 10);
  const address = { address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House" };
  const month = monthStart(todayAt(address, now));

  // A company with an unlimited and a limited manager, a property with a leased
  // and a vacant unit, a tenant, a charge and a repair request with a photo
  async function build(letter: string, onlinePayments: boolean) {
    const name = `Co${letter} ${tag}`;
    const company = await prisma.company.create({ data: { name, onlinePayments } });
    const property = await prisma.property.create({
      data: {
        ...address,
        name: `Place${letter} ${tag}`,
        companyId: company.id,
        units: {
          create: ["1", "2"].map((unitNumber) => ({ unitNumber, bedrooms: 1, bathrooms: 1, monthlyRent: 500 })),
        },
      },
      include: { units: { orderBy: { unitNumber: "asc" } } },
    });
    const user = (role: "MANAGER" | "TENANT", who: string, more = {}) =>
      prisma.user.create({
        data: { name: `${who}${letter} ${tag}`, email: `${who}${letter}@${tag}.test`.toLowerCase(), passwordHash: "x", role, companyId: company.id, ...more },
      });
    const all = await user("MANAGER", "All");
    const limited = await user("MANAGER", "Limited", {
      managerLimit: { create: {} },
      propertyAccess: { create: { propertyId: property.id } },
    });
    const tenantUser = await user("TENANT", "Ten");
    const tenant = await prisma.tenant.create({ data: { userId: tenantUser.id } });
    const [leased, vacant] = property.units;
    await prisma.unit.update({ where: { id: leased.id }, data: { status: "OCCUPIED" } });
    const lease = await prisma.lease.create({
      data: {
        tenantId: tenant.id,
        unitId: leased.id,
        status: "ACTIVE",
        startDate: new Date(Date.now() - 400 * day),
        endDate: new Date(Date.now() + 90 * day),
        rentAmount: 500,
        securityDeposit: 0,
        payments: { create: { amount: 500, periodMonth: new Date(0), dueDate: new Date(Date.now() - 5 * day) } },
      },
      include: { payments: true },
    });
    const request = await prisma.maintenanceRequest.create({
      data: {
        unitId: leased.id,
        tenantId: tenant.id,
        title: `Leak${letter} ${tag}`,
        description: "Water on the floor",
        photoUrl: `https://${letter}.private.blob.vercel-storage.com/maintenance/${letter}.png`,
      },
    });
    return { letter, company, property, all, limited, tenantUser, tenant, leased, vacant, lease, payment: lease.payments[0], request };
  }
  type World = Awaited<ReturnType<typeof build>>;

  let a: World, b: World, admin: string;
  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });
  const managersOf = (w: World) => [w.all.id, w.limited.id];
  const photo = async (id: string) => (await getPhoto(new Request("http://x"), { params: Promise.resolve({ id }) })).status;
  const show = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);

  // Everything of a company that must not change
  const snapshot = async (w: World) => ({
    company: await prisma.company.findUnique({ where: { id: w.company.id } }),
    places: await prisma.property.findMany({
      where: { companyId: w.company.id },
      orderBy: { id: "asc" },
      include: {
        creator: true,
        access: { orderBy: { userId: "asc" } },
        units: { orderBy: { id: "asc" }, include: { leases: { include: { payments: true } }, requests: true } },
      },
    }),
    users: await prisma.user.findMany({
      where: { companyId: w.company.id },
      orderBy: { id: "asc" },
      include: { tenant: true, managerLimit: true, propertyAccess: true },
    }),
  });

  beforeAll(async () => {
    vi.stubEnv("PRIVATE_BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_store_secret");
    a = await build("A", true);
    b = await build("B", false);
    admin = (await prisma.user.create({ data: { name: "Admin", email: `admin@${tag}.test`, passwordHash: "x", role: "ADMIN" } })).id;
  });

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    blob.get.mockReset().mockImplementation(async () => ({ statusCode: 200, stream: new Blob(["img"]).stream(), blob: { contentType: "image/png" } }));
    blob.put.mockReset().mockResolvedValue({ url: "https://x.private.blob.vercel-storage.com/maintenance/new.png" });
    checkout.mockReset().mockResolvedValue({ id: `cs_${randomUUID()}`, url: "https://stripe.test" });
    closeCheckout.mockReset().mockResolvedValue("closed");
    retrieveSession.mockReset().mockResolvedValue({ payment_intent: { status: "processing" } });
    sendEmail.mockReset().mockResolvedValue({ sent: true });
  });

  afterAll(async () => {
    const property = { company: { name: { endsWith: tag } } };
    await prisma.payment.deleteMany({ where: { lease: { unit: { property } } } });
    await prisma.maintenanceRequest.deleteMany({ where: { unit: { property } } });
    await prisma.lease.deleteMany({ where: { unit: { property } } });
    await prisma.property.deleteMany({ where: property });
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: `${tag}.test` } } });
    await prisma.user.deleteMany({ where: { OR: [{ email: { endsWith: `${tag}.test` } }, { tenant: { invitation: { email: { endsWith: `${tag}.test` } } } }] } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  it("refuses every manager action on another company, and changes nothing", async () => {
    const place = { ...address, name: "Hacked" };
    const unitValues = { unitNumber: "9", bedrooms: "1", bathrooms: "1", monthlyRent: "1" };
    const terms = { startDate: dateIn(0), endDate: dateIn(90), rentAmount: "500", securityDeposit: "0", dueDay: "1" };
    const notFound = { error: expect.stringContaining("not found") };
    const freeTenant = async (w: World) => {
      const user = await prisma.user.create({
        data: { name: "Free", email: `${randomUUID()}@${tag}.test`, passwordHash: "x", companyId: w.company.id, tenant: { create: {} } },
        include: { tenant: true },
      });
      return user.tenant!.id;
    };
    const free = { a: await freeTenant(a), b: await freeTenant(b) };

    for (const [me, them, myTenant, theirTenant] of [[a, b, free.a, free.b], [b, a, free.b, free.a]] as const) {
      const before = await snapshot(them);
      for (const manager of managersOf(me)) {
        as(manager);
        expect(await updateProperty(them.property.id, {}, form(place))).toMatchObject(notFound);
        expect(await deleteProperty(them.property.id, {})).toMatchObject(notFound);
        expect(await sharePropertyWithManager(them.property.id, {}, form({ email: me.limited.email! }))).toMatchObject(notFound);
        expect(await removeManagerFromProperty(them.property.id, them.limited.id, {})).toMatchObject(notFound);
        expect(await createUnit(them.property.id, {}, form(unitValues))).toMatchObject(notFound);
        expect(await updateUnit(them.vacant.id, {}, form(unitValues))).toMatchObject(notFound);
        expect(await deleteUnit(them.property.id, them.vacant.id, {})).toMatchObject(notFound);
        // Their unit with my tenant, my unit with their tenant, and both theirs
        for (const [tenantId, unitId] of [[myTenant, them.vacant.id], [theirTenant, me.vacant.id], [theirTenant, them.vacant.id]]) {
          expect(await createLease({}, form({ ...terms, tenantId, unitId }))).toMatchObject(notFound);
        }
        expect(await endLease(them.lease.id, {})).toMatchObject(notFound);
        expect(await markPaymentPaid(them.payment.id, {}, form({ method: "cash" }))).toMatchObject(notFound);
        for (const id of [them.tenant.id, theirTenant]) {
          expect(await updateTenant(id, {}, form({ name: "Bad", email: `bad@${tag}.test`, phone: "" }))).toMatchObject(notFound);
          expect(await resetTenantPassword(id, {})).toMatchObject(notFound);
          expect(await deleteTenant(id, true, {})).toMatchObject(notFound);
        }
        expect(await completeRequest(them.request.id, {}, form({ cost: "1" }))).toMatchObject(notFound);
        await expect(createRentCheckout(them.payment.id)).rejects.toThrow("Forbidden");
        expect(checkout).not.toHaveBeenCalled();
      }
      expect(await snapshot(them)).toEqual(before);
    }
  });

  it("answers 'not found' for another company's addresses, and opens their own", async () => {
    const pages = (w: World) => [
      () => PropertyPage({ params: Promise.resolve({ id: w.property.id }) }),
      () => EditUnitPage({ params: Promise.resolve({ id: w.property.id, unitId: w.leased.id }) }),
      () => TenantPage({ params: Promise.resolve({ id: w.tenant.id }) }),
      () => LeasePage({ params: Promise.resolve({ id: w.lease.id }) }),
    ];
    for (const [me, them] of [[a, b], [b, a]]) {
      for (const manager of managersOf(me)) {
        as(manager);
        for (const open of pages(them)) await expect(open()).rejects.toThrow("404");
        // My property's address with their unit
        await expect(EditUnitPage({ params: Promise.resolve({ id: me.property.id, unitId: them.leased.id }) })).rejects.toThrow("404");
        for (const open of pages(me)) expect(await open()).toBeTruthy();
      }
    }
  });

  it("lists and counts only their own company", async () => {
    for (const [me, them] of [[a, b], [b, a]]) {
      for (const manager of managersOf(me)) {
        as(manager);
        for (const page of [ManagerDashboard, PropertiesPage, TenantsPage, LeasesPage, NewLeasePage, ManagerMaintenance]) {
          const html = await show(page());
          expect(html).not.toMatch(new RegExp(`(Place|Ten|Leak|All|Limited|Co)${them.letter} ${tag}`));
          if (page !== NewLeasePage) expect(html).toMatch(new RegExp(`(Place|Ten|Leak)${me.letter} ${tag}`));
        }
        const names = (await getPropertyManagers(me.property)).map((m) => m.id);
        expect(names.sort()).toEqual(managersOf(me).sort());
      }
    }
  });

  it("shares a property only inside the company, with the same answer as for an unknown email", async () => {
    as(a.all.id);
    const share = async (email: string) => (await sharePropertyWithManager(a.property.id, {}, form({ email }))).fieldErrors;
    const unknown = await share(`nobody@${tag}.test`);
    expect(unknown?.email).toEqual([expect.stringContaining("No active manager in your company")]);
    for (const manager of [b.all, b.limited]) expect(await share(manager.email!)).toEqual(unknown);
    expect(await getManagerProperties(b.limited.id)).toEqual([b.property.id]);
  });

  it("still keeps the company apart if a manager was somehow given another company's property", async () => {
    await prisma.propertyAccess.create({ data: { userId: b.limited.id, propertyId: a.property.id } });
    as(b.limited.id);
    await expect(PropertyPage({ params: Promise.resolve({ id: a.property.id }) })).rejects.toThrow("404");
    await expect(LeasePage({ params: Promise.resolve({ id: a.lease.id }) })).rejects.toThrow("404");
    expect(await photo(a.request.id)).toBe(404);
    await prisma.propertyAccess.delete({ where: { userId_propertyId: { userId: b.limited.id, propertyId: a.property.id } } });
  });

  it("puts new properties and tenants in the manager's own company, whatever the form says", async () => {
    as(b.all.id);
    const name = `New ${tag}`;
    await expect(createProperty({}, form({ ...address, name, companyId: a.company.id }))).rejects.toThrow("redirect");
    expect(await prisma.property.findFirstOrThrow({ where: { name } })).toMatchObject({ companyId: b.company.id });
    const email = `new@${tag}.test`;
    expect(await createTenant({}, form({ name: "New", email, phone: "", companyId: a.company.id }))).toMatchObject({ ok: true });
    expect(await prisma.user.findFirstOrThrow({ where: { tenant: { invitation: { email } } } })).toMatchObject({ companyId: b.company.id });
  });

  it("shows a photo only to its company's managers and the tenant who sent it", async () => {
    for (const [me, them] of [[a, b], [b, a]]) {
      for (const manager of managersOf(me)) {
        as(manager);
        expect(await photo(me.request.id)).toBe(200);
        blob.get.mockClear();
        expect(await photo(them.request.id)).toBe(404);
        expect(blob.get).not.toHaveBeenCalled();
      }
      as(me.tenantUser.id, "TENANT");
      expect(await photo(me.request.id)).toBe(200);
      expect(await photo(them.request.id)).toBe(404);
    }
    for (const role of ["ADMIN", "TWO_STEP_PENDING"]) {
      as(role === "ADMIN" ? admin : a.all.id, role);
      expect(await photo(a.request.id)).toBe(404);
    }
    as(a.all.id);
    expect(await photo("nothing")).toBe(404);
    // The page links to the check, never to the store
    const html = await show(ManagerMaintenance());
    expect(html).toContain(`/api/photos/${a.request.id}`);
    expect(html).not.toContain("blob.vercel-storage.com");
  });

  it("stores new photos privately, and never in the public store instead", async () => {
    as(a.tenantUser.id, "TENANT");
    const send = () =>
      submitMaintenanceRequest({}, form({ title: "Broken door", description: "It does not close", photo: new File(["img"], "me.png", { type: "image/png" }) }));
    expect(await send()).toEqual({ ok: true });
    expect(blob.put).toHaveBeenCalledWith(expect.stringMatching(/^maintenance\/[\w-]+\.png$/), expect.anything(), expect.objectContaining({ access: "private" }));

    blob.put.mockClear();
    vi.stubEnv("PRIVATE_BLOB_READ_WRITE_TOKEN", "");
    expect(await send()).toMatchObject({ error: expect.stringContaining("Photos can't be uploaded") });
    expect(blob.put).not.toHaveBeenCalled();
    vi.stubEnv("PRIVATE_BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_store_secret");
  });

  it("takes rent online only for a company that has it, and tells Stripe which one", async () => {
    as(b.tenantUser.id, "TENANT");
    await expect(createRentCheckout(b.payment.id)).rejects.toThrow("not available");
    await expect(createRentCheckout(a.payment.id)).rejects.toThrow("Forbidden");
    expect(checkout).not.toHaveBeenCalled();
    let html = await show(TenantPayments());
    expect(html).not.toContain("Pay rent");
    expect(html).toContain("pay your property manager directly");

    as(a.tenantUser.id, "TENANT");
    html = await show(TenantPayments());
    expect(html).toContain("Pay rent");
    await expect(createRentCheckout(a.payment.id)).rejects.toThrow("redirect https://stripe.test");
    expect(checkout.mock.calls[0][0].metadata).toMatchObject({ paymentId: a.payment.id, companyId: a.company.id });
  });

  it("offers only card and bank account for rent, with the tenant's email filled in", async () => {
    for (const [id, role] of [[a.tenantUser.id, "TENANT"], [a.all.id, "MANAGER"]]) {
      as(id, role);
      await expect(createRentCheckout(a.payment.id)).rejects.toThrow("redirect https://stripe.test");
      expect(checkout.mock.lastCall![0]).toMatchObject({
        allowed_payment_method_types: ["card", "us_bank_account"],
        wallet_options: { link: { display: "never" } },
        customer_email: a.tenantUser.email,
      });
    }
  });

  it("lets rent be paid again after a bank payment failed, but not while one is processing", async () => {
    // Stripe says "complete" for both, so only our own status tells them apart
    closeCheckout.mockResolvedValue("completed");
    const charge = await prisma.payment.create({
      data: { leaseId: a.lease.id, amount: 500, periodMonth: new Date(Date.UTC(1971, 0, 1)), dueDate: new Date(), stripeSessionId: `cs_${randomUUID()}` },
    });
    const byHand = () => markPaymentPaid(charge.id, {}, form({ method: "check" }));

    as(a.tenantUser.id, "TENANT");
    await expect(createRentCheckout(charge.id)).rejects.toThrow("already being processed");
    as(a.all.id);
    expect(await byHand()).toMatchObject({ error: expect.stringContaining("already paid this online") });
    expect(checkout).not.toHaveBeenCalled();

    const fail = () => prisma.payment.update({ where: { id: charge.id }, data: { status: "FAILED" } });
    await fail();
    as(a.tenantUser.id, "TENANT");
    await expect(createRentCheckout(charge.id)).rejects.toThrow("redirect https://stripe.test");
    expect(await prisma.payment.findUnique({ where: { id: charge.id } })).toMatchObject({ status: "PENDING" });

    await fail();
    as(a.all.id);
    expect(await byHand()).toEqual({ ok: true });
    await prisma.payment.delete({ where: { id: charge.id } });
  });

  it("shows a bank payment as processing until it clears or fails, without reminders", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
    // Its own company, so the only charge is this one, overdue for 5 days
    const w = await build("P", true);
    const status = async () => (await prisma.payment.findUniqueOrThrow({ where: { id: w.payment.id } })).status;
    const reminders = async () => {
      sendEmail.mockClear();
      await sendReminders(new Date(), { id: w.company.id });
      return sendEmail.mock.calls.length;
    };
    const tell = async (type: string, id: string, payment_status = "unpaid") => {
      const object = { id, mode: "payment", payment_status, payment_intent: "pi_1", metadata: { paymentId: w.payment.id, companyId: w.company.id } };
      const body = JSON.stringify({ type: `checkout.session.${type}`, data: { object } });
      const res = await rentWebhook(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": "x" } }));
      expect(res.status).toBe(200);
    };
    const pay = async () => {
      as(w.tenantUser.id, "TENANT");
      await expect(createRentCheckout(w.payment.id)).rejects.toThrow("redirect https://stripe.test");
      return (await prisma.payment.findUniqueOrThrow({ where: { id: w.payment.id } })).stripeSessionId!;
    };
    const leasePage = () => {
      as(w.all.id);
      return show(LeasePage({ params: Promise.resolve({ id: w.lease.id }) } as Parameters<typeof LeasePage>[0]));
    };

    const first = await pay();
    expect(await status()).toBe("PENDING");
    await tell("completed", first);
    expect(await status()).toBe("PROCESSING");

    let html = await show(TenantPayments());
    expect(html).toContain("Processing");
    expect(html).not.toContain("Pay rent");
    expect(html).not.toContain("Overdue");
    html = await show(TenantHome());
    expect(html).toContain("Your payment is processing");
    expect(html).not.toContain("Overdue");
    await expect(createRentCheckout(w.payment.id)).rejects.toThrow("already being processed");
    html = await leasePage();
    expect(html).toContain("Processing");
    expect(html).not.toContain("Overdue");
    expect(await show(ManagerDashboard())).toContain("Nothing overdue");
    expect(await reminders()).toBe(0);

    // It fails: the tenant can pay again and is reminded again
    sendEmail.mockClear();
    await tell("async_payment_failed", first);
    expect(await status()).toBe("FAILED");
    expect(sendEmail).toHaveBeenCalled();
    as(w.tenantUser.id, "TENANT");
    expect(await show(TenantPayments())).toContain("Pay rent");
    expect(await reminders()).toBe(1);

    // Old news about the first try changes nothing, before or after a new one
    await tell("completed", first);
    expect(await status()).toBe("FAILED");
    checkout.mockResolvedValue({ id: `cs_${randomUUID()}`, url: "https://stripe.test" });
    const second = await pay();
    expect(second).not.toBe(first);
    await tell("completed", first);
    expect(await status()).toBe("PENDING");

    await tell("completed", second);
    await tell("async_payment_succeeded", second, "paid");
    expect(await prisma.payment.findUnique({ where: { id: w.payment.id } })).toMatchObject({ status: "PAID", method: "us_bank_account" });
    await tell("completed", second);
    expect(await status()).toBe("PAID");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  });

  it("asks to verify a bank account typed in by hand, and still counts the charge as owed", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
    // Overdue for 5 days
    const w = await build("V", true);
    const row = () => prisma.payment.findUniqueOrThrow({ where: { id: w.payment.id } });
    const set = (data: object) => prisma.payment.update({ where: { id: w.payment.id }, data });
    const tell = async (type: string, id: string, payment_status = "unpaid") => {
      const object = { id, mode: "payment", payment_status, payment_intent: "pi_1", metadata: { paymentId: w.payment.id, companyId: w.company.id } };
      return rentWebhook(new Request("http://x", { method: "POST", body: JSON.stringify({ type: `checkout.session.${type}`, data: { object } }), headers: { "stripe-signature": "x" } }));
    };
    const waiting = { payment_intent: { status: "requires_action", next_action: { type: "verify_with_microdeposits", verify_with_microdeposits: { hosted_verification_url: "https://verify.test/abc" } } } };
    const leasePage = () => show(LeasePage({ params: Promise.resolve({ id: w.lease.id }) } as Parameters<typeof LeasePage>[0]));
    const tenant = () => as(w.tenantUser.id, "TENANT");
    const bank = `cs_bank_${tag}`;
    await set({ stripeSessionId: bank });

    // Without an answer from Stripe it sends the event again later
    retrieveSession.mockRejectedValueOnce(new Error("offline"));
    await expect(tell("completed", bank)).rejects.toThrow("offline");
    expect((await row()).status).toBe("PENDING");

    retrieveSession.mockResolvedValue(waiting);
    await tell("completed", bank);
    expect((await row()).status).toBe("VERIFYING");

    tenant();
    let html = await show(TenantPayments());
    expect(html).toContain("Verify your bank account to finish paying");
    expect(html).toContain('href="https://verify.test/abc"');
    expect(html).toContain("Pay by card instead");
    expect(html).toContain("Overdue");
    expect(html).not.toContain("Processing");
    expect(await show(TenantHome())).toContain("Verify your bank account to finish paying");

    // Stripe can't be reached: no link, but the page works
    retrieveSession.mockRejectedValueOnce(new Error("offline"));
    html = await show(TenantPayments());
    expect(html).toContain("Pay by card instead");
    expect(html).not.toContain("https://verify.test");

    as(w.all.id);
    html = await leasePage();
    expect(html).toContain("Overdue");
    expect(html).toContain("Tenant still has to verify their bank account");
    expect(await show(ManagerDashboard())).not.toContain("Nothing overdue");
    sendEmail.mockClear();
    await sendReminders(new Date(), { id: w.company.id });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].text).toContain("Verify your bank account to finish paying");

    // A card page doesn't replace the bank payment before it is paid
    tenant();
    const card = `cs_card_${tag}`;
    checkout.mockResolvedValue({ id: card, url: "https://stripe.test" });
    await expect(createRentCheckout(w.payment.id)).rejects.toThrow("redirect https://stripe.test");
    expect(checkout.mock.lastCall![0].allowed_payment_method_types).toEqual(["card"]);
    expect(checkout.mock.lastCall![0].expires_at).toBeGreaterThan(Date.now() / 1000 + 30 * 60);
    expect(await row()).toMatchObject({ status: "VERIFYING", stripeSessionId: bank });
    await tell("completed", card, "paid");
    expect(await row()).toMatchObject({ status: "PAID", stripeSessionId: card });
    // Verified after all: the second payment is refunded, and a failure is no news
    await tell("async_payment_succeeded", bank, "paid");
    expect(refund).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_1" }), expect.anything());
    sendEmail.mockClear();
    await tell("async_payment_failed", bank);
    expect((await row()).status).toBe("PAID");
    expect(sendEmail).not.toHaveBeenCalled();

    // Marked paid by hand, and then the bank payment arrives: refunded as well
    refund.mockClear();
    await set({ status: "VERIFYING", stripeSessionId: bank });
    as(w.all.id);
    expect(await markPaymentPaid(w.payment.id, {}, form({ method: "check" }))).toEqual({ ok: true });
    await tell("async_payment_succeeded", bank, "paid");
    expect(refund).toHaveBeenCalledTimes(1);

    // Verified: processing from then on, and no second payment
    await set({ status: "VERIFYING", stripeSessionId: bank });
    retrieveSession.mockResolvedValue({ payment_intent: { status: "processing" } });
    closeCheckout.mockResolvedValue("completed");
    expect(await markPaymentPaid(w.payment.id, {}, form({ method: "check" }))).toMatchObject({ error: expect.stringContaining("already paid this online") });
    tenant();
    checkout.mockClear();
    await expect(createRentCheckout(w.payment.id)).rejects.toThrow("already being processed");
    expect(checkout).not.toHaveBeenCalled();
    html = await show(TenantPayments());
    expect(html).toContain("Processing");
    expect(html).not.toContain("Pay by card instead");
    expect((await row()).status).toBe("PROCESSING");

    // Never verified: failed, and the tenant hears about it
    await set({ status: "VERIFYING" });
    await tell("async_payment_failed", bank);
    expect((await row()).status).toBe("FAILED");
    expect(sendEmail).toHaveBeenCalled();

    // Stripe's names of payment methods aren't shown
    as(w.all.id);
    for (const [method, label] of [["us_bank_account", "bank"], ["link", "card"], ["card", "card"], ["check", "check"]]) {
      await set({ status: "PAID", method });
      expect(await leasePage()).toContain(`Paid (${label})`);
    }
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  });

  it("keeps payments, failures, refunds and accounts to verify in the lease's history, once each", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
    const w = await build("H", true);
    const other = await build("I", true);
    const send = async (type: string, object: object) => {
      // Stripe may send everything twice
      for (let i = 0; i < 2; i++) {
        const res = await rentWebhook(new Request("http://x", { method: "POST", body: JSON.stringify({ type, data: { object } }), headers: { "stripe-signature": "x" } }));
        expect(res.status).toBe(200);
      }
    };
    const tell = (type: string, id: string, payment_status = "unpaid") =>
      send(`checkout.session.${type}`, { id, mode: "payment", payment_status, payment_intent: "pi_1", metadata: { paymentId: w.payment.id, companyId: w.company.id } });
    const set = (data: object) => prisma.payment.update({ where: { id: w.payment.id }, data });
    // What the page shows under History, newest first
    const history = async (of = w) => {
      as(of.all.id);
      const html = await show(LeasePage({ params: Promise.resolve({ id: of.lease.id }) } as Parameters<typeof LeasePage>[0]));
      const list = html.split(">History</h2>")[1]?.split("</ul>")[0] ?? "";
      return list.split("<li").slice(1).map((li) => li.split("</p>")[0].replace(/^[^>]*>/, "").replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'"));
    };
    // The status of the charge, on the manager's page and the tenant's
    const badges = async () => {
      const status = (html: string) => html.split('data-label="Status"')[1].split("</td>")[0].replace(/^[^>]*>/, "").replace(/<[^>]+>/g, "");
      as(w.all.id);
      const manager = status(await show(LeasePage({ params: Promise.resolve({ id: w.lease.id }) } as Parameters<typeof LeasePage>[0])));
      as(w.tenantUser.id, "TENANT");
      return [manager, status(await show(TenantPayments()))];
    };
    const ten = w.tenantUser.name;
    expect(await history()).toEqual([]);

    // Verifying, never done, so it fails. A page that was just left isn't news.
    const [bank, card, left] = ["bank", "card", "left"].map((x) => `cs_${x}_h_${tag}`);
    retrieveSession.mockResolvedValue({ payment_intent: { status: "requires_action" } });
    await set({ stripeSessionId: bank });
    await tell("completed", bank);
    await tell("async_payment_failed", bank);
    await set({ stripeSessionId: left, status: "PENDING" });
    await tell("expired", left);
    const before = [
      `${ten} made a bank payment that failed: January 1970, $500`,
      `${ten} started a bank payment, and has to verify the bank account before it is sent: January 1970, $500`,
    ];
    expect(await history()).toEqual(before);

    // Paid, then a second payment that is refunded: once from our side, and once as Stripe's news of it
    await set({ stripeSessionId: card, status: "PENDING" });
    await tell("completed", card, "paid");
    const duplicate = { id: `re_dup_${tag}`, amount: 50000, reason: "duplicate", payment_intent: "pi_2" };
    refund.mockResolvedValue(duplicate);
    const refundOf = (id: string) => listSessions.mockResolvedValue({ data: [{ id, metadata: { paymentId: w.payment.id } }] });
    refundOf(bank);
    await tell("async_payment_succeeded", bank, "paid");
    await send("refund.created", duplicate);
    // The charge keeps its own payment
    expect(await badges()).toEqual(["Paid (bank)", "Paid"]);
    // By hand in the Stripe Dashboard, in part, and it bounces
    refundOf(card);
    const byHand = { id: `re_hand_${tag}`, amount: 12550, reason: null, payment_intent: "pi_1" };
    await send("refund.created", byHand);
    expect(await badges()).toEqual(["Paid · $125.50 refunded", "Paid · $125.50 refunded"]);
    await send("refund.failed", byHand);
    expect(await badges()).toEqual(["Paid (bank)", "Paid"]);
    // A subscription's refund, when both use one Stripe account
    listSessions.mockResolvedValue({ data: [{ metadata: {} }] });
    await send("refund.created", { ...byHand, id: `re_sub_${tag}` });
    expect(await history()).toEqual([
      "Stripe couldn't refund $125.50 to the tenant: January 1970",
      "Stripe refunded $125.50 to the tenant: January 1970",
      "Stripe refunded $500 to the tenant, as a second payment: January 1970",
      `${ten} paid online by bank: January 1970, $500`,
      ...before,
    ]);

    // All of it, in two parts, whatever reason was chosen in Stripe. It isn't owed again.
    refundOf(card);
    await send("refund.created", { ...byHand, id: `re_part_${tag}`, amount: 20000, reason: "duplicate" });
    expect(await badges()).toEqual(["Paid · $200 refunded", "Paid · $200 refunded"]);
    await send("refund.created", { ...byHand, id: `re_rest_${tag}`, amount: 30000 });
    expect(await badges()).toEqual(["Refunded", "Refunded"]);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: w.payment.id } })).status).toBe("PAID");
    as(w.tenantUser.id, "TENANT");
    expect(await show(TenantPayments())).not.toContain("Pay rent");
    expect(await show(TenantHome())).toContain("all paid up");
    sendEmail.mockClear();
    await sendReminders(new Date(), { id: w.company.id });
    expect(sendEmail).not.toHaveBeenCalled();
    as(w.all.id);
    expect(await show(ManagerDashboard())).toContain("Nothing overdue");

    // By hand, with the manager's name. Nothing of the other lease's.
    as(other.all.id);
    expect(await markPaymentPaid(other.payment.id, {}, form({ method: "check" }))).toEqual({ ok: true });
    expect(await markPaymentPaid(other.payment.id, {}, form({ method: "cash" }))).toMatchObject({ error: "Already marked as paid." });
    expect(await history(other)).toEqual([`${signedIn.name} marked as paid: January 1970, $500 (check)`]);

    // Paid before this was kept: made up from the charge
    await prisma.paymentEvent.deleteMany({ where: { leaseId: other.lease.id } });
    expect(await history(other)).toEqual(["A manager marked as paid: January 1970, $500 (check)"]);

    // A failed payment stays in the history of a charge that is cancelled
    const fee = await prisma.payment.create({
      data: {
        leaseId: w.lease.id, amount: 40, dueDate: new Date(), stripeSessionId: `cs_fee_${tag}`, status: "PROCESSING",
        oneOff: { create: { leaseId: w.lease.id, description: "New key", amount: 40, dueDate: new Date(), addedByName: "Pat" } },
      },
    });
    await tell("async_payment_failed", fee.stripeSessionId!);
    as(w.all.id);
    expect(await cancelCharge(fee.id, {})).toEqual({ ok: true });
    expect(await history()).toContain(`${ten} made a bank payment that failed: New key, $40`);
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  });

  it("tells the tenant and the property's managers once when a bank payment fails", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pm.test");
    const w = await build("F", true);
    const manager = (who: string, more: object) =>
      prisma.user.create({ data: { name: who, email: `${who}f@${tag}.test`, passwordHash: "x", role: "MANAGER", companyId: w.company.id, ...more } });
    await manager("elsewhere", { managerLimit: { create: {} } });
    await manager("off", { accountState: { create: { disabledAt: new Date() } } });
    // Sends the event for a payment on its way, and returns who got which email
    const fail = async (type = "async_payment_failed") => {
      const id = `cs_${randomUUID()}`;
      await prisma.payment.update({ where: { id: w.payment.id }, data: { status: "PROCESSING", stripeSessionId: id } });
      const send = () =>
        rentWebhook(new Request("http://x", { method: "POST", body: JSON.stringify({ type: `checkout.session.${type}`, data: { object: { id, mode: "payment" } } }), headers: { "stripe-signature": "x" } }));
      sendEmail.mockClear();
      expect((await send()).status).toBe(200);
      expect((await send()).status).toBe(200); // a repeat
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: w.payment.id } })).status).toBe("FAILED");
      return sendEmail.mock.calls.map(([m]) => m);
    };
    const managers = [w.all.email, w.limited.email].sort();

    let [toTenant, ...toManagers] = await fail();
    expect(toTenant.to).toBe(w.tenantUser.email);
    expect(toTenant.subject).toBe("Your rent payment failed: $500.00 for January 1970");
    expect(toTenant.html).toContain(">Pay rent</a>");
    expect(toTenant.text).toContain("https://pm.test/tenant/payments");
    expect(toManagers.map((m) => m.to).sort()).toEqual(managers);
    expect(toManagers[0].text).toContain(w.tenantUser.name);
    expect(toManagers[0].text).toContain(`https://pm.test/manager/leases/${w.lease.id}`);

    // A Checkout page that was left open and expired is no news
    expect(await fail("expired")).toEqual([]);

    // One email that can't be sent doesn't stop the others
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await fail()).toHaveLength(3);

    // No way to pay online any more: no "Pay rent"
    await prisma.company.update({ where: { id: w.company.id }, data: { onlinePayments: false } });
    [toTenant, ...toManagers] = await fail();
    expect(toTenant.html).not.toContain("Pay rent");
    expect(toTenant.text).toContain(`contact ${w.company.name}`);
    expect(toManagers).toHaveLength(2);

    // A disabled company's managers can't sign in
    await prisma.disabledCompany.create({ data: { companyId: w.company.id } });
    expect((await fail()).map((m) => m.to)).toEqual([w.tenantUser.email]);
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  });

  it("goes by the day at the property for a lease's end, and its first month", async () => {
    const w = await build("Z", true); // in Alabama, so Central time
    await prisma.lease.update({ where: { id: w.lease.id }, data: { status: "ENDED" } });
    const evening = new Date("2027-01-01T03:54:00Z"); // 9:54 PM on December 31
    const only = { id: w.company.id };
    const months = async (leaseId: string) =>
      (await prisma.payment.findMany({ where: { leaseId }, orderBy: { periodMonth: "asc" } })).map((p) => p.periodMonth!.toISOString().slice(0, 7));
    const status = async (id: string) => (await prisma.lease.findUniqueOrThrow({ where: { id } })).status;
    const add = async (dates: { startDate: string; endDate: string }) => {
      const values = { tenantId: w.tenant.id, unitId: w.vacant.id, rentAmount: "500", securityDeposit: "0", dueDay: "1", ...dates };
      await expect(createLease({}, form(values))).rejects.toThrow("redirect /manager/leases/");
      return prisma.lease.findFirstOrThrow({ where: { unitId: values.unitId, status: "ACTIVE" } });
    };

    // Only the clock: the database needs real timers
    vi.useFakeTimers({ toFake: ["Date"], now: evening });
    try {
      as(w.all.id);
      // The last day isn't over yet
      const short = await add({ startDate: "2026-12-01", endDate: "2026-12-31" });
      expect(await months(short.id)).toEqual(["2026-12"]);
      expect(await expireLeases(new Date("2027-01-01T05:59:00Z"), only)).toEqual({ ended: 0, failed: 0 });
      expect(await status(short.id)).toBe("ACTIVE");
      expect(await expireLeases(new Date("2027-01-01T06:00:00Z"), only)).toEqual({ ended: 1, failed: 0 });
      expect(await status(short.id)).toBe("ENDED");

      // December first, and January from the job on the 1st
      const long = await add({ startDate: "2026-12-01", endDate: "2027-11-30" });
      expect(await months(long.id)).toEqual(["2026-12"]);
      expect(await generateRent(evening, only)).toEqual({ created: 0, failed: 0 });
      expect(await generateRent(new Date("2027-01-01T11:00:00Z"), only)).toEqual({ created: 1, failed: 0 });
      expect(await months(long.id)).toEqual(["2026-12", "2027-01"]);
      // Ended that evening, January isn't owed
      expect(await endLease(long.id, {})).toMatchObject({ ok: true });
      expect(await months(long.id)).toEqual(["2026-12"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("adds a one-off charge that is paid, reminded about and kept like rent", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
    const w = await build("O", true);
    const values = { description: "  Lock \n change ", amount: "75.50", dueDate: dateIn(2) };
    const add = (more = {}, id = w.lease.id) => addCharge(id, {}, form({ ...values, ...more }));
    const charges = () => prisma.payment.findMany({ where: { leaseId: w.lease.id, periodMonth: null }, include: { oneOff: true }, orderBy: { createdAt: "asc" } });

    // Not for tenants, other companies, managers without the property, or nonsense
    as(w.tenantUser.id, "TENANT");
    await expect(add()).rejects.toThrow("Forbidden");
    as(b.all.id);
    expect(await add()).toMatchObject({ error: "Lease not found." });
    const elsewhere = await prisma.user.create({ data: { name: "E", email: `e@${tag}.test`, passwordHash: "x", role: "MANAGER", companyId: w.company.id, managerLimit: { create: {} } } });
    as(elsewhere.id);
    expect(await add()).toMatchObject({ error: "Lease not found." });
    as(w.limited.id);
    for (const bad of [{ amount: "0" }, { amount: "-5" }, { amount: "1.234" }, { amount: "1e3" }, { amount: "" }, { description: " " }, { description: "x".repeat(101) }, { dueDate: dateIn(-5) }, { dueDate: dateIn(500) }, { dueDate: "" }]) {
      const result = await add(bad);
      expect([bad, Object.keys(result.fieldErrors ?? {})]).toEqual([bad, Object.keys(bad)]);
      expect(result.values).toMatchObject(bad);
    }
    expect(await charges()).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();

    // Two on one lease, also for the same thing, next to the rent
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pm.test");
    expect(await add()).toEqual({ ok: true, message: "Added: Lock change, $75.50. We emailed the tenant." });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail).toMatchObject({ to: w.tenantUser.email, subject: "New charge: $75.50 for Lock change" });
    expect(mail.text).toContain(`Due: ${new Date(dateIn(2)).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })}`);
    expect(mail.html).toMatch(/href="https:\/\/pm\.test\/tenant\/payments"[^>]*>Pay now</);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    expect(await add({ amount: "20" })).toMatchObject({ ok: true });
    const [charge, second] = await charges();
    expect(charge).toMatchObject({ status: "PENDING", oneOff: { description: "Lock change", addedByName: "Pat" } });
    let html = await show(LeasePage({ params: Promise.resolve({ id: w.lease.id }) } as Parameters<typeof LeasePage>[0]));
    expect(html).toContain("January 1970");
    expect(html).toContain("added a charge: Lock change, $75.50");

    // The tenant pays it like rent, under its own name
    as(w.tenantUser.id, "TENANT");
    html = await show(TenantPayments());
    expect(html).toContain("Lock change");
    expect(html).toContain(">Pay</button>");
    await expect(createRentCheckout(charge.id)).rejects.toThrow("redirect https://stripe.test");
    expect(checkout.mock.lastCall![0].line_items[0].price_data).toMatchObject({ unit_amount: 7550, product_data: { name: "Lock change" } });

    // Reminded about by name, and so when its bank payment fails
    await prisma.payment.update({ where: { id: w.payment.id }, data: { status: "PAID" } });
    sendEmail.mockClear();
    await sendReminders(new Date(), { id: w.company.id });
    expect(sendEmail.mock.calls.map(([m]) => m.subject).sort()).toEqual([expect.stringMatching(/^Payment reminder: \$20\.00/), expect.stringMatching(/^Payment reminder: \$75\.50/)]);
    const { stripeSessionId } = await prisma.payment.findUniqueOrThrow({ where: { id: charge.id } });
    sendEmail.mockClear();
    const body = JSON.stringify({ type: "checkout.session.async_payment_failed", data: { object: { id: stripeSessionId, mode: "payment" } } });
    await rentWebhook(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": "x" } }));
    expect(sendEmail.mock.calls[0][0].subject).toBe("Your payment failed: $75.50 for Lock change");
    expect(sendEmail.mock.calls[0][0].text).not.toMatch(/\brent\b/);

    // Overdue on the dashboard, and still owed after the lease has ended
    await prisma.payment.update({ where: { id: charge.id }, data: { dueDate: new Date(Date.now() - 2 * day) } });
    as(w.all.id);
    expect(await show(ManagerDashboard())).toContain("Lock change");
    expect(await endLease(w.lease.id, {})).toMatchObject({ ok: true });
    expect((await charges()).map((c) => c.id)).toEqual([charge.id, second.id]);
    expect(await add({ description: "Broken window" })).toMatchObject({ ok: true });
    expect(await markPaymentPaid(charge.id, {}, form({ method: "cash" }))).toEqual({ ok: true });
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  });

  it("cancels a one-off charge only while it is unpaid, tells the tenant and keeps the history", async () => {
    const w = await build("C", true);
    const add = async (description: string) => {
      as(w.limited.id);
      expect(await addCharge(w.lease.id, {}, form({ description, amount: "75", dueDate: dateIn(2) }))).toMatchObject({ ok: true });
      sendEmail.mockClear();
      return (await prisma.oneOffCharge.findFirstOrThrow({ where: { leaseId: w.lease.id, description } })).paymentId!;
    };
    const set = (id: string, data: object) => prisma.payment.update({ where: { id }, data });
    const page = () => show(LeasePage({ params: Promise.resolve({ id: w.lease.id }) } as Parameters<typeof LeasePage>[0]));
    const id = await add("Lock change");

    // Not for tenants or other companies, and never a month's rent
    as(w.tenantUser.id, "TENANT");
    await expect(cancelCharge(id, {})).rejects.toThrow("Forbidden");
    as(b.all.id);
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("not found") });
    as(w.limited.id);
    expect(await cancelCharge(w.payment.id, {})).toMatchObject({ error: expect.stringContaining("not found") });

    // Not while the tenant can still verify a bank account for it
    await set(id, { status: "VERIFYING", stripeSessionId: `cs_${randomUUID()}` });
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("can't be cancelled yet") });

    // Not once money is on its way, or while Stripe can't say
    await set(id, { status: "PROCESSING" });
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("processing") });
    expect(await page()).not.toContain("Cancel charge");
    await set(id, { status: "PAID" });
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("already paid") });
    await set(id, { status: "PENDING", stripeSessionId: `cs_${randomUUID()}` });
    closeCheckout.mockResolvedValueOnce("completed");
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("already paid this online") });
    closeCheckout.mockRejectedValueOnce(new Error("offline"));
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("Couldn't reach Stripe") });
    // The tenant opens a new payment page at the same moment
    closeCheckout.mockImplementationOnce(async () => {
      await set(id, { stripeSessionId: `cs_${randomUUID()}` });
      return "closed";
    });
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("changed just now") });
    expect(await prisma.payment.count({ where: { id } })).toBe(1);
    expect(await prisma.oneOffCharge.count({ where: { leaseId: w.lease.id, cancelledAt: { not: null } } })).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();

    // Unpaid: gone everywhere but in the history, and the tenant is told once
    expect(await page()).toContain("Cancel charge");
    closeCheckout.mockClear();
    expect(await cancelCharge(id, {})).toEqual({ ok: true });
    expect(closeCheckout).toHaveBeenCalledTimes(1);
    expect(await cancelCharge(id, {})).toMatchObject({ error: expect.stringContaining("not found") });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: w.tenantUser.email, subject: "Charge cancelled: $75 for Lock change" });
    let html = await page();
    expect(html).toContain("added a charge: Lock change, $75, due");
    expect(html).toContain("cancelled the charge: Lock change, $75");
    expect(html).not.toContain("Cancel charge");
    expect(html).not.toContain("couldn&#x27;t email");
    as(w.tenantUser.id, "TENANT");
    expect(await show(TenantPayments())).not.toContain("Lock change");
    await expect(createRentCheckout(id)).rejects.toThrow("not found");

    // One whose bank payment failed can be cancelled too. If the tenant can't be
    // told, the history says so.
    const failed = await add("Broken window");
    await set(failed, { status: "FAILED", stripeSessionId: `cs_${randomUUID()}` });
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await cancelCharge(failed, {})).toEqual({ ok: true });
    html = await page();
    expect(html).toContain("cancelled the charge: Broken window, $75");
    expect(html).toContain("couldn&#x27;t email the tenant");
    // So this tenant gets no reminders in the tests after this
    await prisma.payment.deleteMany({ where: { leaseId: w.lease.id } });
    await endLease(w.lease.id, {});
  });

  it("lets only admins add, rename and give an owner to a company", async () => {
    as(a.all.id);
    await expect(createCompany({}, form({ name: `Mine ${tag}` }))).rejects.toThrow("Forbidden");
    await expect(updateCompany(a.company.id, {}, form({ name: "Mine", ownerId: "" }))).rejects.toThrow("Forbidden");

    as(admin, "ADMIN");
    const name = `Third ${tag}`;
    expect(await createCompany({}, form({ name }))).toMatchObject({ ok: true });
    const third = await prisma.company.findUniqueOrThrow({ where: { name } });
    expect(third).toMatchObject({ onlinePayments: false, ownerId: null });
    expect((await createCompany({}, form({ name: name.toUpperCase() }))).fieldErrors?.name).toBeTruthy();
    expect((await createCompany({}, form({ name: " " }))).fieldErrors?.name).toBeTruthy();

    const save = (ownerId: string, newName = name) => updateCompany(third.id, {}, form({ name: newName, ownerId }));
    for (const bad of [a.all.id, a.tenantUser.id, "nobody"]) expect(await save(bad)).toMatchObject({ error: expect.stringContaining("Choose an admin") });
    expect(await save("", a.company.name)).toMatchObject({ error: expect.stringContaining("already has this name") });
    expect(await save(admin, `Renamed ${tag}`)).toEqual({ ok: true });
    expect(await prisma.company.findUnique({ where: { id: third.id } })).toMatchObject({ name: `Renamed ${tag}`, ownerId: admin });
    expect(await updateCompany(a.company.id, {}, form({ name: a.company.name, ownerId: a.all.id }))).toEqual({ ok: true });

    // Who did what is kept, also for a save that changed nothing (no entry)
    expect(await save(admin, `Renamed ${tag}`)).toEqual({ ok: true });
    const events = await prisma.companyEvent.findMany({ where: { companyId: third.id }, orderBy: { createdAt: "asc" } });
    const email = `admin@${tag}.test`;
    expect(events.map((e) => [e.action, e.actorEmail, e.detail])).toEqual([
      ["CREATED", email, null],
      ["TRIAL_STARTED", email, expect.stringContaining("Until")],
      ["RENAMED", email, `Was ${name}`],
      ["OWNER_CHANGED", email, `${email} (was not recorded)`],
    ]);
    expect(await show(CompaniesPage())).toContain(`Added by: ${email}`);
    expect(await show(HistoryPage())).toContain("renamed the company");
  });

  it("disables one company only, and enabling brings everything back", async () => {
    const only = { name: { endsWith: tag } };
    const setStatus = (disabled: boolean, reason = "") => changeCompanyStatus(b.company.id, disabled, {}, form({ reason }));
    const valid = async (user: { id: string; role: "ADMIN" | "MANAGER" | "TENANT" }) =>
      (await checkSession(user.id, user.role, { twoStep: false, signedInAt: Date.now() })) !== "ended";
    const unused = (user: { id: string }) => prisma.user.count({ where: { AND: [canBeUnused, { id: user.id }] } });
    const charges = (w: World) => prisma.payment.count({ where: { leaseId: w.lease.id, periodMonth: month } });
    const repair = () => submitMaintenanceRequest({}, form({ title: "Broken door", description: "It does not close" }));
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    await prisma.payment.updateMany({ where: { id: { in: [a.payment.id, b.payment.id] } }, data: { dueDate: today, status: "PENDING" } });
    // So that being disabled is the only reason B's tenant can't pay
    await prisma.company.update({ where: { id: b.company.id }, data: { onlinePayments: true } });
    for (const user of [b.all, b.tenantUser]) {
      await prisma.loginToken.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + day) } });
      await prisma.inactivityWarning.create({ data: { userId: user.id, sentAt: now } });
    }
    const before = await snapshot(b);

    as(a.all.id);
    await expect(setStatus(true)).rejects.toThrow("Forbidden");
    as(admin, "ADMIN");
    expect(await changeCompanyStatus("nothing", true, {}, form({}))).toEqual({ error: "Company not found." });
    expect(await setStatus(true, "x".repeat(201))).toMatchObject({ error: expect.stringContaining("200") });
    expect(await setStatus(true, "Contract ended")).toEqual({ ok: true });
    expect(await setStatus(true)).toMatchObject({ error: expect.stringContaining("already changed") });
    expect(await snapshot(b)).toEqual(before);

    // Managers are out, and their emailed links too; everyone else isn't
    for (const manager of [b.all, b.limited]) {
      expect(await valid(manager)).toBe(false);
      expect(await isDisabled(manager.id)).toBe(true);
      expect(await unused(manager)).toBe(0);
    }
    for (const user of [a.all, a.limited, a.tenantUser, b.tenantUser]) expect(await valid(user)).toBe(true);
    expect(await prisma.loginToken.count({ where: { userId: b.all.id } })).toBe(0);
    expect(await prisma.loginToken.count({ where: { userId: b.tenantUser.id } })).toBe(1);

    // Tenants can look, but not pay or send requests
    as(b.tenantUser.id, "TENANT");
    expect(await show(TenantHome())).toContain(b.property.name);
    expect(await show(TenantPayments())).not.toContain("Pay rent");
    const repairs = await show(TenantMaintenance());
    expect(repairs).toContain(b.request.title);
    expect(repairs).not.toContain("New request");
    expect(await photo(b.request.id)).toBe(200);
    await expect(createRentCheckout(b.payment.id)).rejects.toThrow("not available");
    expect(await repair()).toMatchObject({ error: expect.stringContaining("contact your property manager") });
    expect(checkout).not.toHaveBeenCalled();

    // Jobs skip it
    await generateRent(now, only);
    await sendReminders(now, only);
    expect([await charges(a), await charges(b)]).toEqual([1, 0]);
    // On the 1st of a month others are reminded as well, of the rent just added
    const reminded = sendEmail.mock.calls.map(([m]) => m.to);
    expect(reminded).toContain(a.tenantUser.email);
    expect(reminded).not.toContain(b.tenantUser.email);

    // No new managers for it, and admins see what happened
    as(admin, "ADMIN");
    const manager = { name: "Late", email: `late@${tag}.test`, companyId: b.company.id, access: "all" };
    expect((await addManager({}, form(manager))).fieldErrors?.companyId?.[0]).toContain("disabled");
    expect(await show(HistoryPage())).toContain("Reason: Contract ended");

    // Back as it was, with this month's rent and no stale "unused" warning
    expect(await setStatus(false)).toEqual({ ok: true });
    expect(await valid(b.all)).toBe(true);
    expect(await unused(b.all)).toBe(1);
    expect(await prisma.inactivityWarning.count({ where: { user: { companyId: b.company.id } } })).toBe(0);
    expect(await charges(b)).toBe(1);
    as(b.tenantUser.id, "TENANT");
    expect(await repair()).toEqual({ ok: true });
    await expect(createRentCheckout(b.payment.id)).rejects.toThrow("redirect https://stripe.test");

    await prisma.company.update({ where: { id: b.company.id }, data: { onlinePayments: false } });
    const ids = { in: [a.lease.id, b.lease.id] };
    await prisma.payment.deleteMany({ where: { leaseId: ids, periodMonth: month } });
    await prisma.reminderLog.deleteMany({ where: { payment: { leaseId: ids } } });
  });

  it("keeps admins from mixing companies by mistake", async () => {
    as(admin, "ADMIN");
    const email = `added@${tag}.test`;
    const values = { name: "Added", email, access: "selected", propertyId: [a.property.id, b.property.id] };
    for (const companyId of ["", "nothing"]) {
      expect((await addManager({}, form({ ...values, companyId }))).fieldErrors?.companyId).toBeTruthy();
    }
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    expect(await addManager({}, form({ ...values, companyId: b.company.id }))).toMatchObject({ ok: true });
    const added = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(added.companyId).toBe(b.company.id);
    expect(await getManagerProperties(added.id)).toEqual([b.property.id]);

    await changeProperties(added.id, {}, form({ access: "selected", propertyId: [a.property.id], shown: [a.property.id, b.property.id] }));
    expect(await getManagerProperties(added.id)).toEqual([]);
    expect(await changeCreator(a.property.id, {}, form({ managerId: b.all.id }))).toEqual({ error: "Choose an active manager." });
    await prisma.user.delete({ where: { id: added.id } });
  });

  it("has a database that refuses mixed records by itself", async () => {
    const terms = { startDate: now, endDate: now, rentAmount: 1, securityDeposit: 0 };
    await expect(prisma.lease.create({ data: { ...terms, tenantId: a.tenant.id, unitId: b.vacant.id } })).rejects.toThrow("different companies");
    await expect(prisma.lease.update({ where: { id: a.lease.id }, data: { unitId: b.vacant.id } })).rejects.toThrow("different companies");
    await expect(prisma.user.update({ where: { id: a.all.id }, data: { companyId: b.company.id } })).rejects.toThrow("can't be changed");
    await expect(prisma.property.update({ where: { id: a.property.id }, data: { companyId: b.company.id } })).rejects.toThrow("can't be changed");
    for (const [role, companyId] of [["MANAGER", null], ["TENANT", null], ["ADMIN", a.company.id]] as const) {
      const email = `${randomUUID()}@${tag}.test`;
      await expect(prisma.user.create({ data: { name: "X", email, passwordHash: "x", role, companyId } })).rejects.toThrow();
    }
    await expect(prisma.company.delete({ where: { id: a.company.id } })).rejects.toThrow();
  });

  it("runs the scheduled jobs for every company, even when one has a problem", async () => {
    // Only this test's companies, as other tests share the database
    const only = { name: { endsWith: tag } };

    // Rent for both
    await generateRent(now, only);
    const charge = (w: World) => prisma.payment.count({ where: { leaseId: w.lease.id, periodMonth: month } });
    expect([await charge(a), await charge(b)]).toEqual([1, 1]);
    await prisma.payment.deleteMany({ where: { leaseId: { in: [a.lease.id, b.lease.id] }, periodMonth: month } });

    // A problem with A's rent doesn't stop B's
    const findMany = prisma.lease.findMany.bind(prisma.lease);
    const spy = vi.spyOn(prisma.lease, "findMany").mockImplementation(((args: Parameters<typeof findMany>[0]) => {
      if (JSON.stringify(args).includes(a.company.id)) throw new Error("A is broken");
      return findMany(args);
    }) as never);
    expect((await generateRent(now, only)).failed).toBe(1);
    spy.mockRestore();
    expect([await charge(a), await charge(b)]).toEqual([0, 1]);
    await prisma.payment.deleteMany({ where: { leaseId: b.lease.id, periodMonth: month } });

    // Reminders name the right company, and one failing email doesn't stop the rest
    const dueAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    await prisma.payment.updateMany({ where: { id: { in: [a.payment.id, b.payment.id] } }, data: { dueDate: dueAt } });
    sendEmail.mockImplementation(async ({ to }: { to: string }) => {
      if (to === a.tenantUser.email) throw new Error("bounced");
      return { sent: true };
    });
    await sendReminders(now, only);
    const mail = (w: World) => sendEmail.mock.calls.map(([m]) => m).find((m) => m.to === w.tenantUser.email);
    expect(mail(a).text).toContain(a.company.name);
    expect(mail(a).text).toContain("Pay online");
    expect(mail(b).text).toContain(b.company.name);
    expect(mail(b).text).not.toContain("Pay online");
    expect(await prisma.reminderLog.count({ where: { paymentId: b.payment.id } })).toBe(1);

    // Both leases run out; ending A's fails once
    await prisma.lease.updateMany({ where: { id: { in: [a.lease.id, b.lease.id] } }, data: { endDate: new Date(Date.now() - 2 * day) } });
    const transaction = prisma.$transaction.bind(prisma);
    let first = true;
    const broken = vi.spyOn(prisma, "$transaction").mockImplementation(((...args: Parameters<typeof transaction>) => {
      if (first) {
        first = false;
        return Promise.reject(new Error("broken"));
      }
      return transaction(...args);
    }) as never);
    expect(await expireLeases(now, only)).toEqual({ ended: 1, failed: 1 });
    broken.mockRestore();
    expect(await expireLeases(now, only)).toEqual({ ended: 1, failed: 0 });
    for (const w of [a, b]) {
      expect(await prisma.lease.findUnique({ where: { id: w.lease.id } })).toMatchObject({ status: "ENDED" });
      expect(await prisma.unit.findUnique({ where: { id: w.leased.id } })).toMatchObject({ status: "VACANT" });
    }
  });
});
