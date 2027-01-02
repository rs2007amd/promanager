import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as contractors from "@/app/manager/contractors/actions";
import * as leases from "@/app/manager/leases/actions";
import * as repairs from "@/app/manager/maintenance/actions";
import * as properties from "@/app/manager/properties/actions";
import * as tenants from "@/app/manager/tenants/actions";
import * as team from "@/app/team-actions";
import { createRentCheckout } from "@/app/tenant/actions";
import * as maintenance from "@/app/tenant/maintenance/actions";
import { getTenantCompany } from "./company-status";
import { generateRent } from "./generate-rent";
import { isReadOnly } from "./plans";
import { prisma } from "./prisma";

const { signedIn } = vi.hoisted(() => ({ signedIn: { id: "", role: "MANAGER", name: "Pat" } }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }), signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("./email", () => ({ sendEmail: async () => ({ sent: true }) }));
vi.mock("./billing-stripe", () => ({ billingReady: () => true, getBilling: () => null }));
vi.mock("./stripe", () => ({
  closeCheckoutSession: async () => "closed",
  getStripe: () => ({ checkout: { sessions: { create: async () => ({ id: `cs_${randomUUID()}`, url: "https://pay.test" }) } } }),
}));

// Every action a manager has. A new one has to be put in one of these lists.
const BLOCKED = ["createProperty", "updateProperty", "sharePropertyWithManager", "createUnit", "updateUnit", "restoreUnit", "createLease", "addCharge", "createTenant", "updateTenant", "sendTenantInvitation", "sendInvitation", "sendAgain"];
const ALLOWED = [
  // Getting down to 3 units
  "deleteProperty", "deleteUnit", "archive", "endLease", "deleteTenant",
  // Tenants notice no difference
  "markPaymentPaid", "cancelCharge", "resetTenantPassword",
  // Repairs, including finding someone to do them
  "createContractor", "updateContractor", "deleteContractor", "assignRequest", "sendLinkAgain", "completeRequest", "reopenRequest", "deleteJobPhoto",
  // Keeping people out, and paying
  "removeManagerFromProperty", "cancelInvite", "cancelTenantInvite", "removeTeamManager", "saveContactEmail", "subscribe", "manageBilling",
];
const TENANT = ["submitMaintenanceRequest"];

it("knows for every manager action whether it works in a read-only company", () => {
  const files = readdirSync("app/manager", { recursive: true, encoding: "utf8" })
    .filter((f) => /actions\.ts$/.test(f))
    .map((f) => `app/manager/${f.replaceAll("\\", "/")}`);
  const found = [...files, "app/team-actions.ts", "app/tenant/maintenance/actions.ts"].flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/^export async function (\w+)/gm)].map((m) => m[1])
  );
  expect(found.sort()).toEqual([...BLOCKED, ...ALLOWED, ...TENANT].sort());
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("a read-only company (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
  };
  const home = { name: `Home ${tag}`, address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House" };
  const unitForm = () => form({ unitNumber: "9", bedrooms: "1", bathrooms: "1", monthlyRent: "900" });
  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });

  async function build() {
    const company = await prisma.company.create({ data: { name: `RO ${tag}`, onlinePayments: true, plan: { create: { status: "READ_ONLY", trialEndsAt: new Date(0), trialClosed: true } } } });
    const user = (who: string, role: "MANAGER" | "TENANT") =>
      prisma.user.create({ data: { name: who, email: `${who}@${tag}.test`, passwordHash: "x", role, companyId: company.id, ...(role === "TENANT" && { tenant: { create: {} } }) }, include: { tenant: true } });
    const owner = await user("owner", "MANAGER");
    const manager = await user("manager", "MANAGER");
    await prisma.company.update({ where: { id: company.id }, data: { ownerId: owner.id } });
    const property = await prisma.property.create({
      data: { ...home, companyId: company.id, units: { create: ["1", "2", "3", "4", "5", "6"].map((unitNumber) => ({ unitNumber, bedrooms: 1, bathrooms: 1, monthlyRent: 900 })) } },
      include: { units: { orderBy: { unitNumber: "asc" } } },
    });
    await prisma.archivedUnit.create({ data: { unitId: property.units[5].id } });
    const tenant = await user("tenant", "TENANT");
    const start = new Date(Date.now() - 40 * 86_400_000);
    const lease = await prisma.lease.create({
      data: {
        tenantId: tenant.tenant!.id, unitId: property.units[0].id, startDate: start, endDate: new Date(Date.now() + 300 * 86_400_000), rentAmount: 900, securityDeposit: 0, status: "ACTIVE",
        payments: { create: { amount: 900, periodMonth: new Date(Date.UTC(2020, 0, 1)), dueDate: start } },
      },
      include: { payments: true },
    });
    await prisma.unit.update({ where: { id: property.units[0].id }, data: { status: "OCCUPIED" } });
    const request = await prisma.maintenanceRequest.create({ data: { unitId: property.units[0].id, tenantId: tenant.tenant!.id, title: "Leak", description: "It is leaking" } });
    const invitation = await prisma.invitation.create({
      data: { companyId: company.id, email: `invited@${tag}.test`, tokenHash: randomUUID(), invitedById: owner.id, allProperties: true, expiresAt: new Date(Date.now() + 1e8) },
    });
    const invited = await prisma.tenant.create({
      data: {
        user: { create: { name: "", email: null, passwordHash: "", companyId: company.id } },
        invitation: { create: { email: `moving-in@${tag}.test`, tokenHash: randomUUID(), invitedBy: owner.email!, expiresAt: new Date(Date.now() + 1e8) } },
      },
    });
    return { invited, company, owner, manager, property, units: property.units, tenant, lease, payment: lease.payments[0], request, invitation };
  }
  let w: Awaited<ReturnType<typeof build>>;

  beforeAll(async () => {
    w = await build();
  });
  afterAll(async () => {
    const mine = { unit: { property: { company: { name: { endsWith: tag } } } } };
    await prisma.maintenanceRequest.deleteMany({ where: mine });
    await prisma.payment.deleteMany({ where: { lease: mine } });
    await prisma.lease.deleteMany({ where: mine });
    await prisma.property.deleteMany({ where: { company: { name: { endsWith: tag } } } });
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: `${tag}.test` } } });
    await prisma.user.deleteMany({ where: { OR: [{ email: { endsWith: `${tag}.test` } }, { tenant: { invitation: { email: { endsWith: `${tag}.test` } } } }] } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("refuses everything that adds or edits, and changes nothing", async () => {
    as(w.owner.id);
    const { id } = w.property;
    const lease = form({ tenantId: w.tenant.tenant!.id, unitId: w.units[1].id, startDate: "2027-01-01", endDate: "2099-01-01", rentAmount: "900", securityDeposit: "0", dueDay: "1" });
    const person = form({ name: "New Person", email: `new@${tag}.test`, phone: "" });
    const tries: Record<(typeof BLOCKED)[number], () => Promise<{ error?: string }>> = {
      createProperty: () => properties.createProperty({}, form(home)),
      updateProperty: () => properties.updateProperty(id, {}, form({ ...home, name: "Changed" })),
      sharePropertyWithManager: () => properties.sharePropertyWithManager(id, {}, form({ email: w.manager.email! })),
      createUnit: () => properties.createUnit(id, {}, unitForm()),
      updateUnit: () => properties.updateUnit(w.units[1].id, {}, unitForm()),
      restoreUnit: () => properties.restoreUnit(id, w.units[5].id, {}),
      createLease: () => leases.createLease({}, lease),
      addCharge: () => leases.addCharge(w.lease.id, {}, form({ description: "Lock change", amount: "75", dueDate: new Date().toISOString().slice(0, 10) })),
      createTenant: () => tenants.createTenant({}, person),
      updateTenant: () => tenants.updateTenant(w.tenant.tenant!.id, {}, person),
      sendTenantInvitation: () => tenants.sendTenantInvitation(w.invited.id, {}),
      sendInvitation: () => team.sendInvitation(w.company.id, {}, form({ email: `x@${tag}.test`, access: "all" })),
      sendAgain: () => team.sendAgain(w.company.id, w.invitation.id, {}),
    };
    expect(Object.keys(tries).sort()).toEqual([...BLOCKED].sort());
    const state = () =>
      Promise.all([
        prisma.property.findMany({ where: { companyId: w.company.id }, include: { units: { include: { archived: true }, orderBy: { id: "asc" } } } }),
        prisma.user.findMany({ where: { companyId: w.company.id }, orderBy: { id: "asc" } }),
        prisma.invitation.findMany({ where: { companyId: w.company.id } }),
        prisma.tenantInvitation.findMany({ where: { tenantId: w.invited.id } }),
        prisma.lease.count({ where: { unit: { propertyId: id } } }),
        prisma.payment.count({ where: { lease: { unit: { propertyId: id } } } }),
      ]);
    const before = await state();
    for (const [name, attempt] of Object.entries(tries)) expect([name, (await attempt()).error]).toEqual([name, expect.stringContaining("read-only")]);
    expect(await state()).toEqual(before);
  });

  it("changes nothing for tenants: rent is charged and paid, and repairs can be asked for", async () => {
    expect(await generateRent(new Date(), { id: w.company.id })).toMatchObject({ created: 1 });
    as(w.tenant.id, "TENANT");
    expect(await getTenantCompany(w.tenant.id)).toMatchObject({ disabled: false, canPayOnline: true });
    await expect(createRentCheckout(w.payment.id)).rejects.toThrow("redirect https://pay.test");
    expect(await maintenance.submitMaintenanceRequest({}, form({ title: "Heating", description: "It is very cold here" }))).toEqual({ ok: true });
  });

  it("still lets managers handle repairs and rent, end leases and get down to 3 units", async () => {
    as(w.owner.id);
    const plumber = { name: `Plumber ${tag}`, trade: "PLUMBER", phone: "334-555-0100", email: `plumber@${tag}.test`, notes: "", licenseNumber: "", insuranceExpiresAt: "" };
    await expect(contractors.createContractor(w.request.id, {}, form(plumber))).rejects.toThrow(`redirect /manager/maintenance/${w.request.id}?contractor=`);
    const { id: contractorId } = await prisma.contractor.findFirstOrThrow({ where: { companyId: w.company.id } });
    expect(await contractors.updateContractor(contractorId, {}, form({ ...plumber, notes: "Fast" }))).toMatchObject({ ok: true });
    const visit = { date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), start: "09:00", end: "11:00" };
    expect(await repairs.assignRequest(w.request.id, {}, form({ who: contractorId, ...visit }))).toMatchObject({ ok: true });
    expect(await repairs.sendLinkAgain(w.request.id, {})).toMatchObject({ ok: true });
    expect(await repairs.completeRequest(w.request.id, {}, form({ cost: "80" }))).toMatchObject({ ok: true });
    expect(await repairs.reopenRequest(w.request.id, {})).toMatchObject({ ok: true });
    expect(await repairs.completeRequest(w.request.id, {}, form({}))).toMatchObject({ ok: true });
    await expect(contractors.deleteContractor(contractorId, {})).rejects.toThrow("redirect");
    expect(await prisma.maintenanceRequest.findUnique({ where: { id: w.request.id } })).toMatchObject({ status: "RESOLVED" });
    expect(await leases.markPaymentPaid(w.payment.id, {}, form({ method: "cash" }))).toEqual({ ok: true });
    const due = new Date();
    const oneOff = await prisma.payment.create({ data: { leaseId: w.lease.id, amount: 75, dueDate: due, oneOff: { create: { leaseId: w.lease.id, description: "Lock change", amount: 75, dueDate: due, addedByName: "Pat" } } } });
    expect(await leases.cancelCharge(oneOff.id, {})).toEqual({ ok: true });
    expect(await tenants.resetTenantPassword(w.tenant.tenant!.id, {})).toHaveProperty("message");
    expect(await tenants.cancelTenantInvite(w.invited.id, {})).toEqual({ ok: true });
    expect(await team.cancelInvite(w.company.id, w.invitation.id, {})).toEqual({ ok: true });
    expect(await team.removeTeamManager(w.company.id, w.manager.id, {})).toEqual({ ok: true });
    expect(await team.saveContactEmail(w.company.id, {}, form({ contactEmail: `office@${tag}.test` }))).toMatchObject({ ok: true });

    expect(await leases.endLease(w.lease.id, {})).toMatchObject({ ok: true });
    // Its history means it can't be deleted, only archived
    expect(await properties.deleteUnit(w.property.id, w.units[0].id, {})).toMatchObject({ error: expect.stringContaining("archive") });
    await expect(properties.archive(w.property.id, w.units[0].id, {})).rejects.toThrow("redirect");
    expect(await isReadOnly(w.company.id)).toBe(true);
    await expect(properties.deleteUnit(w.property.id, w.units[1].id, {})).rejects.toThrow("redirect");
    expect(await isReadOnly(w.company.id)).toBe(false);
  });
});
