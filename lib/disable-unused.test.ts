import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccount, setAccountDisabled } from "./accounts";
import { AUTOMATIC_ACTOR, disableIfStillUnused, disableUnused } from "./disable-unused";
import { prisma } from "./prisma";
import type { Role } from "./roles";
import { testCompany } from "./test-company";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("./email", () => ({ sendEmail }));

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("disableUnused (database)", () => {
  const domain = `${randomUUID()}.test`;
  const start = new Date("2027-06-01T07:00:00Z");
  const day = (n: number) => new Date(start.getTime() + n * 86_400_000);
  // Only this test's accounts, as other tests share the database
  const run = (n: number) => disableUnused(day(n), { email: { endsWith: domain } });
  const off = async (id: string) => !!(await getAccount(id))?.disabledAt;
  const add = async (role: Role) =>
    (
      await prisma.user.create({
        data: {
          name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: "x", role, createdAt: start,
          companyId: await testCompany(domain, role),
          accountState: { create: { lastActiveAt: start } },
          ...(role === "TENANT" && { tenant: { create: {} } }),
        },
      })
    ).id;
  let propertyId = "";
  let admin = "";
  const addLease = async (userId: string, status: "ACTIVE" | "PENDING" | "ENDED", payment?: "PENDING" | "PAID") => {
    propertyId ||= (await prisma.property.create({ data: { name: domain, address: "x", city: "x", state: "x", zip: "x", propertyType: "APARTMENT", companyId: (await testCompany(domain))! } })).id;
    const unit = await prisma.unit.create({ data: { propertyId, unitNumber: randomUUID(), bedrooms: 1, bathrooms: 1, monthlyRent: 1 } });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { userId } });
    await prisma.lease.create({
      data: {
        tenantId: tenant.id, unitId: unit.id, startDate: start, endDate: start, rentAmount: 1, securityDeposit: 0, status,
        ...(payment && { payments: { create: { amount: 1, periodMonth: start, dueDate: start, status: payment } } }),
      },
    });
  };
  const clean = async () => {
    const mine = { tenant: { user: { email: { endsWith: domain } } } };
    await prisma.payment.deleteMany({ where: { lease: mine } });
    await prisma.lease.deleteMany({ where: mine });
    await prisma.unit.deleteMany({ where: { property: { name: domain } } });
    await prisma.property.deleteMany({ where: { name: domain } });
    propertyId = "";
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: domain } } });
    await prisma.tenant.deleteMany({ where: { user: { email: { endsWith: domain } } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
  };

  beforeEach(async () => {
    await clean();
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    admin = await add("ADMIN");
  });
  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it("warns once, then disables and records it", async () => {
    const id = await add("MANAGER");
    expect(await run(75)).toMatchObject({ warned: 0 });
    expect(await run(76)).toMatchObject({ warned: 1, disabled: 0 });
    expect(await run(77)).toMatchObject({ warned: 0, disabled: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].text).toContain("August 30, 2027");
    expect(await run(90)).toMatchObject({ disabled: 1 });
    expect(await off(id)).toBe(true);
    expect(await off(admin)).toBe(false);
    expect(await prisma.accountEvent.findFirst({ where: { userId: id } })).toMatchObject({
      action: "DISABLED", actorEmail: AUTOMATIC_ACTOR, reason: "Not used for 90 days",
    });
    expect(await run(91)).toMatchObject({ warned: 0, disabled: 0 });
  });

  it("disables nobody while emails can't be sent", async () => {
    const id = await add("MANAGER");
    sendEmail.mockResolvedValue({ sent: false });
    expect(await run(200)).toMatchObject({ notConfigured: 1, disabled: 0 });
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    sendEmail.mockRejectedValue(new Error("down"));
    expect(await run(300)).toMatchObject({ failed: 1, disabled: 0 });
    expect(await run(301).then(() => off(id))).toBe(false);
  });

  it("leaves tenants who still need their account alone", async () => {
    const [active, upcoming, owes, done] = [await add("TENANT"), await add("TENANT"), await add("TENANT"), await add("TENANT")];
    await addLease(active, "ACTIVE");
    await addLease(upcoming, "PENDING");
    await addLease(owes, "ENDED", "PENDING");
    await addLease(done, "ENDED", "PAID");
    expect(await run(166)).toMatchObject({ warned: 1 });
    expect(await run(180)).toMatchObject({ disabled: 1 });
    expect(await Promise.all([active, upcoming, owes, done].map(off))).toEqual([false, false, false, true]);
  });

  it("checks again right before disabling", async () => {
    const [back, leased, unused] = [await add("MANAGER"), await add("TENANT"), await add("MANAGER")];
    await prisma.inactivityWarning.createMany({ data: [back, leased, unused].map((userId) => ({ userId, sentAt: day(1) })) });
    await prisma.accountState.update({ where: { userId: back }, data: { lastActiveAt: day(199) } });
    await addLease(leased, "ACTIVE");
    expect(await disableIfStillUnused(back, day(200))).toBe(false);
    expect(await disableIfStillUnused(leased, day(200))).toBe(false);
    expect(await disableIfStillUnused(unused, day(200))).toBe(true);
    expect(await disableIfStillUnused(unused, day(200))).toBe(false);
  });

  it("gives an account an admin turned back on a fresh start", async () => {
    const id = await add("MANAGER");
    await run(76);
    await run(90);
    expect(await setAccountDisabled({ actorId: admin, userId: id, disabled: false })).toBe("ok");
    await prisma.accountEvent.updateMany({ where: { userId: id, action: "ENABLED" }, data: { createdAt: day(100) } });
    expect(await run(101)).toMatchObject({ warned: 0, disabled: 0 });
    expect(await run(176)).toMatchObject({ warned: 1, disabled: 0 });
  });
});
