import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { createManager, checkSession, getAccount, isDisabled, resetTwoStep, setAccountDisabled } from "./accounts";
import { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";
import type { Role } from "./roles";
import { testCompany } from "./test-company";

afterEach(() => vi.restoreAllMocks());

describe("before the migration has run", () => {
  const dbError = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "x" });

  const change = { changedAt: new Date(5), keptSignIn: new Date(-1) };

  it("still sees that an account is disabled while the company table is missing", async () => {
    vi.spyOn(prisma.user, "findUnique")
      .mockRejectedValueOnce(dbError("P2021"))
      .mockResolvedValueOnce({ role: "TENANT", accountState: { disabledAt: new Date(0), lastActiveAt: null }, passwordChange: change } as never);
    expect(await getAccount("x")).toEqual({ role: "TENANT", disabledAt: new Date(0), lastActiveAt: null, passwordChange: change, twoStepSince: null });
  });

  it("does not hide any other database problem", async () => {
    vi.spyOn(prisma.user, "findUnique").mockRejectedValue(dbError("P1001"));
    await expect(checkSession("x", "TENANT", { twoStep: true, signedInAt: 1 })).rejects.toThrow();
  });
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("accounts (database)", () => {
  const domain = `${randomUUID()}.test`;
  const add = async (role: Role) =>
    (await prisma.user.create({ data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: "x", role, companyId: await testCompany(domain, role) } })).id;
  const valid = async (id: string, role: Role, now?: Date) => (await checkSession(id, role, { twoStep: true, signedInAt: 1, now })) !== "ended";

  afterAll(async () => {
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: domain } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
    await prisma.$disconnect();
  });

  it("adds a manager with a working password and records who did it", async () => {
    const email = `${randomUUID()}@${domain}`;
    const companyId = (await testCompany(domain))!;
    const input = { name: "Mo", email, companyId, actorEmail: "boss@x.test", propertyIds: null };
    const password = await createManager(input);
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { events: true } });
    expect(user).toMatchObject({ role: "MANAGER", companyId });
    expect(await bcrypt.compare(password!, user.passwordHash)).toBe(true);
    expect(user.events).toMatchObject([{ action: "CREATED", userEmail: email, actorEmail: "boss@x.test" }]);

    // Same email again: refused, and nothing about the account changes
    expect(await createManager({ ...input, name: "Other" })).toBeNull();
    expect(await prisma.user.findUniqueOrThrow({ where: { email }, include: { events: true } })).toEqual(user);
  });

  it("disabling ends sessions and sign-in links; enabling brings the account back", async () => {
    const [admin, tenant] = [await add("ADMIN"), await add("TENANT")];
    await prisma.loginToken.create({ data: { userId: tenant, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 1e6) } });
    expect(await valid(tenant, "TENANT")).toBe(true);

    expect(await setAccountDisabled({ actorId: admin, userId: tenant, disabled: true, reason: "Moved out" })).toBe("ok");
    expect(await valid(tenant, "TENANT")).toBe(false);
    expect(await isDisabled(tenant)).toBe(true);
    expect(await prisma.loginToken.count({ where: { userId: tenant } })).toBe(0);
    expect(await setAccountDisabled({ actorId: admin, userId: tenant, disabled: true })).toBe("unchanged");

    expect(await setAccountDisabled({ actorId: admin, userId: tenant, disabled: false })).toBe("ok");
    expect(await valid(tenant, "TENANT")).toBe(true);
    const events = await prisma.accountEvent.findMany({ where: { userId: tenant }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => [e.action, e.reason])).toEqual([["DISABLED", "Moved out"], ["ENABLED", null]]);
  });

  it("only lets an enabled admin do it, and never to themselves", async () => {
    const [admin, other, manager, tenant] = [await add("ADMIN"), await add("ADMIN"), await add("MANAGER"), await add("TENANT")];
    expect(await setAccountDisabled({ actorId: admin, userId: admin, disabled: true })).toBe("self");
    expect(await setAccountDisabled({ actorId: manager, userId: tenant, disabled: true })).toBe("not_admin");
    expect(await setAccountDisabled({ actorId: admin, userId: "nobody", disabled: true })).toBe("not_found");
    expect(await setAccountDisabled({ actorId: admin, userId: other, disabled: true })).toBe("ok");
    expect(await setAccountDisabled({ actorId: other, userId: tenant, disabled: true })).toBe("not_admin");
  });

  it("two admins disabling each other at once leaves one enabled", async () => {
    for (let i = 0; i < 5; i++) {
      const [a, b] = [await add("ADMIN"), await add("ADMIN")];
      const results = await Promise.all([
        setAccountDisabled({ actorId: a, userId: b, disabled: true }),
        setAccountDisabled({ actorId: b, userId: a, disabled: true }),
      ]);
      expect(results.sort()).toEqual(["not_admin", "ok"]);
    }
  });

  it("ends the session when the account is deleted or its role changes", async () => {
    const id = await add("MANAGER");
    expect(await valid(id, "MANAGER")).toBe(true);
    expect(await valid(id, "ADMIN")).toBe(false);
    await prisma.user.delete({ where: { id } });
    expect(await valid(id, "MANAGER")).toBe(false);
  });

  it("records activity at most hourly, and not for half a sign-in", async () => {
    const id = await add("MANAGER");
    const last = async () => (await getAccount(id))?.lastActiveAt?.getTime();
    const start = new Date("2026-01-01T00:00:00Z");
    expect(await checkSession(id, "MANAGER", { twoStep: false, signedInAt: 1, now: start })).toBe("pending");
    expect(await last()).toBeUndefined();
    expect(await Promise.all(Array.from({ length: 5 }, () => valid(id, "MANAGER", start)))).not.toContain(false);
    await valid(id, "MANAGER", new Date(start.getTime() + 59 * 60_000));
    expect(await last()).toBe(start.getTime());
    const later = new Date(start.getTime() + 61 * 60_000);
    await valid(id, "MANAGER", later);
    expect(await last()).toBe(later.getTime());
  });

  it("resets the two-step login of managers and tenants, not of admins, and records it", async () => {
    const [admin, other, manager, tenant] = [await add("ADMIN"), await add("ADMIN"), await add("MANAGER"), await add("TENANT")];
    for (const userId of [other, manager, tenant]) {
      await prisma.twoStep.create({ data: { userId, lastStep: 0, recoveryCodes: { create: { codeHash: "x" } }, passkeys: { create: { id: randomUUID(), publicKey: new Uint8Array([1]), counter: 0, name: "Mac" } } } });
    }
    const session = { twoStep: true, signedInAt: Date.now() };
    expect(await checkSession(manager, "MANAGER", session)).toBe("signed_in");

    expect(await resetTwoStep({ actorId: manager, userId: tenant })).toBe("not_admin");
    expect(await resetTwoStep({ actorId: admin, userId: other })).toBe("not_found");
    expect(await prisma.twoStep.count({ where: { userId: { in: [other, manager, tenant] } } })).toBe(3);

    expect(await resetTwoStep({ actorId: admin, userId: manager, reason: "Lost phone" })).toBe("ok");
    expect(await resetTwoStep({ actorId: admin, userId: manager })).toBe("not_set_up");
    expect(await resetTwoStep({ actorId: admin, userId: tenant })).toBe("ok");
    expect(await prisma.passkey.count({ where: { userId: { in: [manager, tenant] } } })).toBe(0);
    expect(await prisma.recoveryCode.count({ where: { userId: { in: [manager, tenant] } } })).toBe(0);
    // Whoever has the lost device is out as well
    expect(await checkSession(manager, "MANAGER", session)).toBe("ended");
    expect(await prisma.accountEvent.findMany({ where: { userId: manager } })).toMatchObject([{ action: "TWO_STEP_RESET", reason: "Lost phone" }]);
  });

  it("keeps the history after the account is deleted", async () => {
    const [admin, tenant] = [await add("ADMIN"), await add("TENANT")];
    await setAccountDisabled({ actorId: admin, userId: tenant, disabled: true });
    const { email } = await prisma.user.delete({ where: { id: tenant } });
    expect(await prisma.accountEvent.findFirst({ where: { userEmail: email! } })).toMatchObject({ userId: null, action: "DISABLED" });
  });
});
