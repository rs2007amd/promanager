import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addManager, changeProperties } from "@/app/admin/accounts/actions";
import { changeCreator } from "@/app/admin/properties/actions";
import { createLease, endLease, markPaymentPaid } from "@/app/manager/leases/actions";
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
import { createTenant, deleteTenant, resetTenantPassword, updateTenant } from "@/app/manager/tenants/actions";
import { createRentCheckout } from "@/app/tenant/actions";
import { completeRequest } from "@/app/manager/maintenance/actions";
import { getDashboardStats } from "./dashboard";
import { prisma } from "./prisma";
import { getManagerFilters, getManagerProperties, getPropertyCreator, getPropertyManagers, setManagerProperties } from "./property-access";
import { testCompany } from "./test-company";

const signedIn = vi.hoisted(() => ({ id: "", role: "MANAGER" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const form = (values: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const v of [value].flat()) data.append(key, v);
  return data;
};

afterEach(() => vi.restoreAllMocks());

it("every manager page and action that reads the database uses the manager's filters", () => {
  const files = readdirSync("app/manager", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("security"))
    .map((f) => [f, readFileSync(join("app/manager", f), "utf8")]);
  const reading = files.filter(([, code]) => /prisma\.\w+\.|getDashboardStats/.test(code));
  expect(reading.length).toBeGreaterThan(8);
  expect(reading.filter(([, code]) => !code.includes("requireManagerFilters()")).map(([f]) => f)).toEqual([]);
});

describe("when a manager's company isn't known", () => {
  const found = (user: unknown) => vi.spyOn(prisma.user, "findUnique").mockResolvedValue(user as never);

  it("refuses instead of showing everything", async () => {
    for (const user of [null, { role: "MANAGER", companyId: null, managerLimit: null }, { role: "ADMIN", companyId: null }]) {
      found(user);
      await expect(getManagerFilters("x")).rejects.toThrow("Forbidden");
    }
    vi.spyOn(prisma.user, "findUnique").mockRejectedValue(new Error("offline"));
    await expect(getManagerFilters("x")).rejects.toThrow("offline");
  });

  it("puts the company in every filter", async () => {
    for (const managerLimit of [null, { userId: "x" }]) {
      found({ role: "MANAGER", companyId: "c1", managerLimit });
      const { property, unit, lease, payment, request, tenant, editableTenant } = await getManagerFilters("x");
      for (const filter of [property, unit, lease, payment, request, tenant, editableTenant]) {
        expect(JSON.stringify(filter)).toContain('"companyId":"c1"');
      }
    }
  });
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("limited managers (database)", () => {
  const tag = randomUUID();
  const day = 24 * 60 * 60_000;
  const soon = new Date(Date.now() + 90 * day).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const addUser = async (role: "ADMIN" | "MANAGER") =>
    (await prisma.user.create({ data: { name: role, email: `${randomUUID()}@${tag}.test`, passwordHash: "x", role, companyId: await testCompany(tag, role) } })).id;
  const addProperty = async (name: string) =>
    (
      await prisma.property.create({
        data: {
          name: `${name} ${tag}`,
          address: "1 Main",
          city: "Town",
          state: "AL",
          zip: "36104",
          propertyType: "House",
          companyId: (await testCompany(tag))!,
          units: { create: { unitNumber: "1", bedrooms: 1, bathrooms: 1, monthlyRent: 500 } },
        },
        include: { units: true },
      })
    );
  const addTenant = async (addedBy?: string) => {
    const user = await prisma.user.create({
      data: {
        name: "Ten",
        email: `${randomUUID()}@${tag}.test`,
        passwordHash: "x",
        companyId: await testCompany(tag),
        tenant: { create: addedBy ? { addition: { create: { managerId: addedBy } } } : {} },
      },
      include: { tenant: true },
    });
    return user.tenant!;
  };
  const addLease = (tenantId: string, unitId: string, status: "ACTIVE" | "ENDED") =>
    prisma.lease.create({
      data: {
        tenantId,
        unitId,
        status,
        startDate: new Date(0),
        endDate: new Date(Date.now() + 90 * day),
        rentAmount: 500,
        securityDeposit: 0,
        payments: { create: { amount: 500, periodMonth: new Date(0), dueDate: new Date(0) } },
      },
      include: { payments: true },
    });

  type Place = Awaited<ReturnType<typeof addProperty>>;
  let admin: string, limited: string, other: string, unlimited: string;
  let mine: Place, theirs: Place;

  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });
  const limit = (managerId: string, selected: string[] | null, shown = selected ?? []) =>
    setManagerProperties({ actorId: admin, managerId, selected, shown });
  const seen = async (managerId: string) => {
    const f = await getManagerFilters(managerId);
    return {
      tenant: async (id: string) => (await prisma.tenant.count({ where: { AND: [f.tenant, { id }] } })) === 1,
      editable: async (id: string) => (await prisma.tenant.count({ where: { AND: [f.editableTenant, { id }] } })) === 1,
    };
  };

  beforeAll(async () => {
    [admin, limited, other, unlimited] = await Promise.all([
      addUser("ADMIN"),
      addUser("MANAGER"),
      addUser("MANAGER"),
      addUser("MANAGER"),
    ]);
    [mine, theirs] = await Promise.all([addProperty("Mine"), addProperty("Theirs")]);
    expect(await limit(limited, [mine.id])).toBe("ok");
    expect(await limit(other, [theirs.id])).toBe("ok");
  });

  beforeEach(() => as(limited));

  afterAll(async () => {
    const property = { name: { endsWith: tag } };
    await prisma.payment.deleteMany({ where: { lease: { unit: { property } } } });
    await prisma.maintenanceRequest.deleteMany({ where: { unit: { property } } });
    await prisma.lease.deleteMany({ where: { unit: { property } } });
    await prisma.property.deleteMany({ where: property });
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: `${tag}.test` } } });
    await prisma.user.deleteMany({ where: { OR: [{ email: { endsWith: `${tag}.test` } }, { tenant: { invitation: { email: { endsWith: `${tag}.test` } } } }] } });
    await prisma.company.deleteMany({ where: { name: tag } });
    await prisma.$disconnect();
  });

  it("refuses every action on someone else's property and changes nothing", async () => {
    const tenant = await addTenant();
    const free = await addTenant(limited);
    const unit = await prisma.unit.create({
      data: { propertyId: theirs.id, unitNumber: "taken", bedrooms: 1, bathrooms: 1, monthlyRent: 1, status: "OCCUPIED" },
    });
    const lease = await addLease(tenant.id, unit.id, "ACTIVE");
    const request = await prisma.maintenanceRequest.create({
      data: { unitId: unit.id, tenantId: tenant.id, title: "Leak", description: "Water on the floor" },
    });
    const snapshot = async () => ({
      place: await prisma.property.findUnique({
        where: { id: theirs.id },
        include: { units: { orderBy: { id: "asc" }, include: { leases: { include: { payments: true } }, requests: true } } },
      }),
      user: await prisma.user.findUnique({ where: { id: tenant.userId }, include: { tenant: true } }),
    });
    const before = await snapshot();

    const place = { name: "Hacked", address: "9 Bad St", city: "Town", state: "AL", zip: "36104", propertyType: "House" };
    const unitValues = { unitNumber: "9", bedrooms: "1", bathrooms: "1", monthlyRent: "1" };
    const terms = { startDate: today, endDate: soon, rentAmount: "500", securityDeposit: "0", dueDay: "1" };
    const vacant = theirs.units[0].id;
    const notFound = { error: expect.stringContaining("not found") };

    expect(await updateProperty(theirs.id, {}, form(place))).toMatchObject(notFound);
    expect(await deleteProperty(theirs.id, {})).toMatchObject(notFound);
    expect(await createUnit(theirs.id, {}, form(unitValues))).toMatchObject(notFound);
    expect(await updateUnit(unit.id, {}, form(unitValues))).toMatchObject(notFound);
    expect(await deleteUnit(theirs.id, vacant, {})).toMatchObject(notFound);
    // Their unit with my tenant, and my unit with their tenant
    expect(await createLease({}, form({ ...terms, tenantId: free.id, unitId: vacant }))).toMatchObject(notFound);
    expect(await createLease({}, form({ ...terms, tenantId: tenant.id, unitId: mine.units[0].id }))).toMatchObject(notFound);
    expect(await endLease(lease.id, {})).toMatchObject(notFound);
    expect(await markPaymentPaid(lease.payments[0].id, {}, form({ method: "cash" }))).toMatchObject(notFound);
    expect(await updateTenant(tenant.id, {}, form({ name: "Bad", email: `x@${tag}.test`, phone: "" }))).toMatchObject(notFound);
    expect(await resetTenantPassword(tenant.id, {})).toMatchObject(notFound);
    expect(await deleteTenant(tenant.id, true, {})).toMatchObject(notFound);
    expect(await completeRequest(request.id, {}, form({}))).toMatchObject(notFound);
    await expect(createRentCheckout(lease.payments[0].id)).rejects.toThrow("Forbidden");
    expect(await snapshot()).toEqual(before);

    // The same calls work for a manager who has the property
    as(other);
    expect(await completeRequest(request.id, {}, form({}))).toMatchObject({ ok: true });
    expect(await markPaymentPaid(lease.payments[0].id, {}, form({ method: "cash" }))).toEqual({ ok: true });
    expect(await endLease(lease.id, {})).toMatchObject({ ok: true });
  });

  it("counts only their own properties on the dashboard", async () => {
    const stats = await getDashboardStats(await getManagerFilters(limited));
    expect(stats).toMatchObject({ totalProperties: 1, occupiedUnits: 0, vacantUnits: 1, overdueCount: 0 });
  });

  it("shows a tenant to every manager who shares the property, and to nobody else", async () => {
    const second = await addUser("MANAGER");
    await limit(second, [mine.id, theirs.id]);
    const tenant = await addTenant();
    await addLease(tenant.id, mine.units[0].id, "ACTIVE");
    expect(await (await seen(limited)).tenant(tenant.id)).toBe(true);
    expect(await (await seen(second)).editable(tenant.id)).toBe(true);
    expect(await (await seen(other)).tenant(tenant.id)).toBe(false);
    expect(await (await seen(unlimited)).editable(tenant.id)).toBe(true);
  });

  it("shows a tenant who never had a lease only to the manager who added them", async () => {
    const email = `${randomUUID()}@${tag}.test`;
    expect(await createTenant({}, form({ name: "New Tenant", email, phone: "" }))).toMatchObject({ ok: true });
    const { id } = await prisma.tenant.findFirstOrThrow({ where: { invitation: { email } } });
    expect(await (await seen(limited)).editable(id)).toBe(true);
    expect(await (await seen(other)).tenant(id)).toBe(false);
    expect(await (await seen(unlimited)).tenant(id)).toBe(true);

    // Once they lease elsewhere, having added them no longer counts
    await addLease(id, theirs.units[0].id, "ACTIVE");
    expect(await (await seen(limited)).tenant(id)).toBe(false);
  });

  it("keeps a past tenant visible, but not editable while they lease elsewhere", async () => {
    const tenant = await addTenant();
    await addLease(tenant.id, mine.units[0].id, "ENDED");
    expect(await (await seen(limited)).editable(tenant.id)).toBe(true);
    await addLease(tenant.id, theirs.units[0].id, "ACTIVE");
    expect(await (await seen(limited)).tenant(tenant.id)).toBe(true);
    expect(await (await seen(limited)).editable(tenant.id)).toBe(false);
    expect(await resetTenantPassword(tenant.id, {})).toEqual({ error: "Tenant not found." });
  });

  it("gives a limited manager the property they add", async () => {
    const values = { name: `Added ${tag}`, address: "2 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House" };
    await expect(createProperty({}, form(values))).rejects.toThrow("redirect /manager/properties/");
    const { id } = await prisma.property.findFirstOrThrow({ where: { name: values.name } });
    expect(await getManagerProperties(limited)).toContain(id);

    // An admin saving a page from before it was added doesn't take it away
    await limit(limited, [mine.id, theirs.id], [mine.id, theirs.id]);
    expect((await getManagerProperties(limited))!.sort()).toEqual([id, mine.id, theirs.id].sort());
    await limit(limited, [mine.id], [mine.id, theirs.id, id]);
    expect(await getManagerProperties(limited)).toEqual([mine.id]);
  });

  it("lets a manager share a property they have, only with an active manager", async () => {
    const receiver = await addUser("MANAGER");
    await limit(receiver, []);
    const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email!;
    const share = (propertyId: string, email: string) => sharePropertyWithManager(propertyId, {}, form({ email }));
    const email = await emailOf(receiver);

    // Not someone else's property, and nothing is given
    expect(await share(theirs.id, email)).toEqual({ error: "Property not found." });
    expect(await getManagerProperties(receiver)).toEqual([]);

    // Unknown, a tenant, an admin and a disabled manager all get the same answer
    const off = await addUser("MANAGER");
    await limit(off, []);
    await prisma.accountState.create({ data: { userId: off, disabledAt: new Date() } });
    const refused = [`nobody@${tag}.test`, await emailOf((await addTenant()).userId), await emailOf(admin), await emailOf(off)];
    for (const e of refused) {
      expect((await share(mine.id, e)).fieldErrors?.email).toEqual([expect.stringContaining("No active manager in your company")]);
    }
    expect(await getManagerProperties(off)).toEqual([]);
    for (const id of [limited, unlimited]) {
      expect((await share(mine.id, await emailOf(id))).fieldErrors?.email).toEqual([expect.stringContaining("already has")]);
    }
    expect(await getManagerProperties(unlimited)).toBeNull();

    expect(await share(mine.id, ` ${email.toUpperCase()} `)).toMatchObject({ ok: true });
    expect(await getManagerProperties(receiver)).toEqual([mine.id]);
    const names = (await getPropertyManagers(mine)).map((m) => m.id);
    expect(names).toEqual(expect.arrayContaining([limited, receiver, unlimited]));
    expect(names).not.toContain(other);
    expect(names).not.toContain(off);
    const event = await prisma.accountEvent.findFirst({ where: { userId: receiver }, orderBy: { createdAt: "desc" } });
    expect(event).toMatchObject({ action: "ACCESS_CHANGED", actorEmail: await emailOf(limited), reason: `Added Mine ${tag}, shared by a manager` });

    // Two people sharing at once gives it once; an admin can take it away
    await limit(receiver, [], [mine.id]);
    const twice = await Promise.all([share(mine.id, email), share(mine.id, email)]);
    expect(twice.filter((r) => r.ok)).toHaveLength(1);
    await limit(receiver, [], [mine.id]);
    expect(await getManagerProperties(receiver)).toEqual([]);
  });

  it("lets only the creator remove a manager from their property", async () => {
    const values = { name: `Created ${tag}`, address: "3 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House" };
    await expect(createProperty({}, form(values))).rejects.toThrow("redirect");
    const { id } = await prisma.property.findFirstOrThrow({ where: { name: values.name } });
    expect(await getPropertyCreator(id)).toBe(limited);
    const [helper, second] = [await addUser("MANAGER"), await addUser("MANAGER")];
    await limit(helper, [id]);
    await limit(second, [id]);
    const error = (text: string) => ({ error: expect.stringContaining(text) });

    // Someone it was shared with can't remove anyone, nor can someone without it
    as(helper);
    expect(await removeManagerFromProperty(id, second, {})).toEqual(error("Only the manager who created"));
    expect(await removeManagerFromProperty(id, limited, {})).toEqual(error("Only the manager who created"));
    as(other);
    expect(await removeManagerFromProperty(id, second, {})).toEqual(error("not found"));
    expect(await getManagerProperties(second)).toEqual([id]);

    as(limited);
    expect(await removeManagerFromProperty(id, limited, {})).toEqual(error("yourself"));
    expect(await removeManagerFromProperty(id, unlimited, {})).toEqual(error("all properties"));
    expect(await getManagerProperties(unlimited)).toBeNull();
    expect(await removeManagerFromProperty(mine.id, second, {})).toEqual(error("Only the manager who created"));
    expect(await removeManagerFromProperty(id, second, {})).toEqual({ ok: true });
    expect(await getManagerProperties(second)).toEqual([]);
    expect(await getManagerProperties(helper)).toEqual([id]);
    expect(await removeManagerFromProperty(id, second, {})).toEqual(error("no longer has"));
    const event = await prisma.accountEvent.findFirst({ where: { userId: second }, orderBy: { createdAt: "desc" } });
    expect(event).toMatchObject({ action: "ACCESS_CHANGED", reason: `Removed Created ${tag}, by the manager who created it` });

    // A creator who lost the property can't manage it any more
    await limit(limited, [mine.id], [mine.id, id]);
    expect(await removeManagerFromProperty(id, helper, {})).toEqual(error("not found"));
    expect(await getManagerProperties(helper)).toEqual([id]);
  });

  it("lets an admin set the creator of an older property", async () => {
    const manager = await addUser("MANAGER");
    await limit(manager, []);
    const set = (managerId: string) => changeCreator(theirs.id, {}, form({ managerId }));
    expect(await getPropertyCreator(theirs.id)).toBeNull();
    await expect(set(manager)).rejects.toThrow("Forbidden");

    as(admin, "ADMIN");
    expect(await changeCreator(theirs.id, {}, form({}))).toMatchObject({ error: expect.any(String) });
    const off = await addUser("MANAGER");
    await prisma.accountState.create({ data: { userId: off, disabledAt: new Date() } });
    for (const id of ["nobody", admin, off]) expect(await set(id)).toEqual({ error: "Choose an active manager." });
    expect(await getPropertyCreator(theirs.id)).toBeNull();

    expect(await set(manager)).toEqual({ ok: true });
    expect(await getPropertyCreator(theirs.id)).toBe(manager);
    expect(await getManagerProperties(manager)).toEqual([theirs.id]);
    expect(await set(manager)).toEqual({ error: "Nothing to change." });
    expect(await set(unlimited)).toEqual({ ok: true });
    expect(await getManagerProperties(unlimited)).toBeNull();
    expect(await set("")).toEqual({ ok: true });
    expect(await getPropertyCreator(theirs.id)).toBeNull();
    const events = await prisma.accountEvent.findMany({ where: { userId: manager }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.reason)).toEqual(["No properties", `Now the creator of Theirs ${tag}`, `No longer the creator of Theirs ${tag}`]);
  });

  it("lets only an admin change access, and records it", async () => {
    const manager = await addUser("MANAGER");
    expect(await getManagerProperties(manager)).toBeNull();
    const change = { managerId: manager, selected: [mine.id], shown: [mine.id] };
    expect(await setManagerProperties({ ...change, actorId: limited })).toBe("not_admin");
    expect(await setManagerProperties({ ...change, actorId: admin, managerId: admin })).toBe("not_found");
    await expect(changeProperties(manager, {}, form({ access: "all" }))).rejects.toThrow("Forbidden");

    as(admin, "ADMIN");
    expect(await changeProperties(manager, {}, form({}))).toMatchObject({ error: expect.any(String) });
    expect(await getManagerProperties(manager)).toBeNull();
    expect(await changeProperties(manager, {}, form({ access: "selected", propertyId: mine.id, shown: [mine.id, theirs.id] }))).toEqual({ ok: true });
    expect(await getManagerProperties(manager)).toEqual([mine.id]);
    expect(await limit(manager, [mine.id])).toBe("unchanged");
    expect(await limit(manager, [], [mine.id])).toBe("ok");
    expect(await getManagerProperties(manager)).toEqual([]);
    expect(await limit(manager, null)).toBe("ok");
    expect(await getManagerProperties(manager)).toBeNull();
    const events = await prisma.accountEvent.findMany({ where: { userId: manager }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => [e.action, e.reason])).toEqual([
      ["ACCESS_CHANGED", `Only Mine ${tag}`],
      ["ACCESS_CHANGED", "No properties"],
      ["ACCESS_CHANGED", "All properties"],
    ]);
  });

  it("adds a manager with the chosen properties, and refuses when none were chosen either way", async () => {
    as(admin, "ADMIN");
    const values = { name: "New Manager", email: `${randomUUID()}@${tag}.test`, companyId: (await testCompany(tag))! };
    const find = () => prisma.user.findUnique({ where: { email: values.email } });
    expect(await addManager({}, form(values))).toMatchObject({ error: expect.any(String) });
    expect(await find()).toBeNull();
    expect(await addManager({}, form({ ...values, access: "selected", propertyId: mine.id }))).toMatchObject({ ok: true });
    expect(await getManagerProperties((await find())!.id)).toEqual([mine.id]);
  });
});
