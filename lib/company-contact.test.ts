import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import HistoryPage from "@/app/admin/history/page";
import TeamPage from "@/app/manager/team/page";
import { saveContactEmail } from "@/app/team-actions";
import { tellTenantAboutCharge } from "./charge-email";
import { getContactEmail } from "./company-contact";
import { tellPaymentFailed } from "./failed-payment";
import { Prisma } from "./generated/prisma/client";
import { buildVisitEmail } from "./job-email";
import { prisma } from "./prisma";
import { sendReminders } from "./send-reminders";

const { signedIn, sendEmail } = vi.hoisted(() => ({ signedIn: { id: "", role: "MANAGER", name: "Pat" }, sendEmail: vi.fn() }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  usePathname: () => "/manager",
}));
vi.mock("./email", () => ({ sendEmail }));

const show = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);

it("names only the company in a visit email without a contact email", () => {
  const visit = { date: new Date("2027-01-08T00:00:00Z"), start: 540, end: 600 };
  const mail = (contactEmail?: string) => buildVisitEmail({ company: "Acme", title: "Leak", news: "scheduled", visit, home: "Home", contactEmail }).text;
  expect(mail()).toContain("Questions? Contact Acme.");
  expect(mail("help@acme.test")).toContain("Questions? Contact Acme (help@acme.test).");
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("a company's contact email (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const address = `office@${tag}.test`;
  const addUser = (role: "ADMIN" | "MANAGER" | "TENANT", companyId: string | null) =>
    prisma.user.create({
      data: { name: `Person ${tag}`, email: `${randomUUID()}@${tag}.test`, passwordHash: "x", role, companyId, ...(role === "TENANT" && { tenant: { create: {} } }) },
      include: { tenant: true },
    });
  async function build(letter: string) {
    const company = await prisma.company.create({ data: { name: `Contact${letter} ${tag}` } });
    const [owner, manager, tenant] = [await addUser("MANAGER", company.id), await addUser("MANAGER", company.id), await addUser("TENANT", company.id)];
    await prisma.company.update({ where: { id: company.id }, data: { ownerId: owner.id } });
    const property = await prisma.property.create({
      data: { name: `Home ${tag}`, address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House", companyId: company.id, units: { create: { unitNumber: "1", bedrooms: 1, bathrooms: 1, monthlyRent: 500, status: "OCCUPIED" } } },
      include: { units: true },
    });
    const lease = await prisma.lease.create({
      data: { tenantId: tenant.tenant!.id, unitId: property.units[0].id, startDate: new Date("2026-01-01"), endDate: new Date("2030-01-01"), rentAmount: 500, securityDeposit: 0, status: "ACTIVE" },
    });
    return { company, owner, manager, tenant, lease };
  }
  let a: Awaited<ReturnType<typeof build>>, b: Awaited<ReturnType<typeof build>>;
  let admin: { id: string };
  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });
  const save = (contactEmail: string, w = a) => {
    const data = new FormData();
    data.set("contactEmail", contactEmail);
    return saveContactEmail(w.company.id, {}, data);
  };

  // The three kinds of email about money that this tenant gets
  async function mails(w: typeof a) {
    sendEmail.mockClear();
    const due = new Date();
    due.setUTCDate(due.getUTCDate() - 5); // overdue in every time zone
    due.setUTCHours(0, 0, 0, 0);
    const session = `cs_${randomUUID()}`;
    const payment = await prisma.payment.create({ data: { leaseId: w.lease.id, amount: 500, periodMonth: new Date("2026-12-01"), dueDate: due, stripeSessionId: session } });
    await sendReminders(new Date(), { id: w.company.id });
    await tellTenantAboutCharge("added", w.lease.id, { description: "Lock", amount: 5, dueDate: due });
    await tellTenantAboutCharge("cancelled", w.lease.id, { description: "Lock", amount: 5, dueDate: due });
    await tellPaymentFailed(session);
    await prisma.payment.delete({ where: { id: payment.id } });
    return sendEmail.mock.calls.map(([m]) => m);
  }

  beforeAll(async () => {
    a = await build("A");
    b = await build("B");
    admin = await addUser("ADMIN", null);
  });
  beforeEach(() => {
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    as(a.owner.id);
  });
  afterAll(async () => {
    await prisma.lease.deleteMany({ where: { unit: { property: { name: `Home ${tag}` } } } });
    await prisma.property.deleteMany({ where: { name: `Home ${tag}` } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("is shown to the company's own tenants, and not in the managers' emails", async () => {
    const before = await mails(a);
    const toTenant = (all: { to: string; text: string; html: string; subject: string }[], w = a) => all.filter((m) => m.to === w.tenant.email);
    expect(toTenant(before)).toHaveLength(4);
    expect(before.some((m) => m.text.includes(address))).toBe(false);

    expect(await save(` ${address.toUpperCase()} `)).toMatchObject({ ok: true, message: expect.stringContaining(address) });
    const after = await mails(a);
    expect(toTenant(after)).toHaveLength(4);
    for (const m of toTenant(after)) for (const body of [m.text, m.html]) expect(body).toContain(`ontact ${a.company.name} (${address}).`);
    const toManagers = after.filter((m) => m.to !== a.tenant.email);
    expect(toManagers).toHaveLength(2);
    for (const m of toManagers) {
      expect(m.text).not.toContain(address);
      expect(m.subject).toMatch(/^Rent payment failed: P/);
    }
    for (const m of await mails(b)) expect(m.text).not.toContain(address);
  });

  it("is changed only by the owner or an admin, and kept in the history", async () => {
    await save(address);
    for (const other of [a.manager, b.owner, a.tenant]) {
      as(other.id, other.role);
      await save("other@else.test").catch(() => {});
      expect(await getContactEmail(a.company.id)).toBe(address);
    }
    as(a.owner.id);
    for (const wrong of ["nope", "a@b.test\nBcc: x@y.test", `${"a".repeat(250)}@b.test`]) expect((await save(wrong)).fieldErrors?.contactEmail).toBeTruthy();
    expect(await getContactEmail(a.company.id)).toBe(address);
    expect(await show(TeamPage())).toContain(`value="${address}"`);

    as(admin.id, "ADMIN");
    const events = () => prisma.companyEvent.findMany({ where: { companyId: a.company.id, action: "CONTACT_CHANGED" }, orderBy: { createdAt: "desc" } });
    const count = (await events()).length;
    expect(await save(address)).toMatchObject({ ok: true });
    expect(await events()).toHaveLength(count); // nothing changed
    expect(await save("")).toMatchObject({ ok: true });
    expect(await getContactEmail(a.company.id)).toBeNull();
    expect((await events())[0]).toMatchObject({ detail: `Removed. Was ${address}` });
    expect(await show(HistoryPage())).toContain("changed the contact email of");
  });

  it("does without it until the migration has run", async () => {
    const missing = new Prisma.PrismaClientKnownRequestError("no table", { code: "P2021", clientVersion: "x" });
    const spy = vi.spyOn(prisma.companyContact, "findMany").mockRejectedValue(missing);
    expect(await getContactEmail(a.company.id)).toBeNull();
    expect(await show(TeamPage())).toContain("Save contact email");
    spy.mockRestore();
  });
});
