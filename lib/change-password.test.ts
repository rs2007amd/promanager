import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { checkSession, setAccountDisabled } from "./accounts";
import { changePassword, checkNewPassword, replacePassword, resetPassword } from "./change-password";
import { generateLoginToken, type LinkKind } from "./login-link";
import { prisma } from "./prisma";
import { testCompany } from "./test-company";

const NEW = "a much better one";

describe("checkNewPassword", () => {
  it("accepts a long new password", () => expect(checkNewPassword("old", NEW, NEW)).toBeNull());

  it("refuses short, too long, unchanged and mistyped ones", () => {
    expect(checkNewPassword("old", "x".repeat(11), "x".repeat(11))?.field).toBe("next");
    expect(checkNewPassword("old", "é".repeat(37), "é".repeat(37))?.field).toBe("next");
    expect(checkNewPassword(NEW, NEW, NEW)?.field).toBe("next");
    expect(checkNewPassword("old", NEW, `${NEW}.`)?.field).toBe("confirm");
  });
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("changePassword (database)", () => {
  const domain = `${randomUUID()}.test`;
  const add = async () =>
    (
      await prisma.user.create({
        data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: await bcrypt.hash("old", 4), role: "TENANT", companyId: await testCompany(domain) },
      })
    ).id;
  const change = (userId: string, signedInAt: number, more = {}) =>
    changePassword({ userId, signedInAt, current: "old", next: NEW, confirm: NEW, ...more });
  const valid = async (id: string, signedInAt: number) => (await checkSession(id, "TENANT", { twoStep: false, signedInAt })) !== "ended";
  const works = async (id: string, password: string) =>
    bcrypt.compare(password, (await prisma.user.findUniqueOrThrow({ where: { id } })).passwordHash);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
    await prisma.$disconnect();
  });

  it("changes it, keeps this session and ends the others", async () => {
    const id = await add();
    const [mine, other] = [Date.now() - 5000, Date.now() - 4000];
    await prisma.loginToken.create({ data: { userId: id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 1e6) } });
    expect(await valid(id, other)).toBe(true);

    expect(await change(id, mine)).toBeNull();
    expect(await works(id, NEW)).toBe(true);
    expect(await works(id, "old")).toBe(false);
    expect(await valid(id, mine)).toBe(true);
    expect(await valid(id, other)).toBe(false);
    expect(await valid(id, 0)).toBe(false);
    expect(await valid(id, Date.now() + 1000)).toBe(true); // signed in afterwards
    expect(await prisma.loginToken.count({ where: { userId: id } })).toBe(0);
  });

  it("needs the current password and stops guessing", async () => {
    const id = await add();
    for (let i = 0; i < 5; i++) expect((await change(id, 1, { current: "guess" }))?.field).toBe("current");
    expect((await change(id, 1))?.error).toContain("Too many");
    expect(await works(id, "old")).toBe(true);
    expect(await valid(id, 5)).toBe(true);
  });

  const link = async (userId: string, kind: LinkKind = "reset", minutes = 15) => {
    const { token, tokenHash } = generateLoginToken(kind);
    await prisma.loginToken.create({ data: { userId, tokenHash, expiresAt: new Date(Date.now() + minutes * 60_000) } });
    return token;
  };
  const reset = (token: unknown, next = NEW, confirm = next) => resetPassword({ token, next, confirm });

  it("a manager's reset ends every session", async () => {
    const id = await add();
    await replacePassword(id, NEW);
    expect(await works(id, NEW)).toBe(true);
    for (const at of [0, 1, Date.now() - 5000]) expect(await valid(id, at)).toBe(false);
    expect(await valid(id, Date.now() + 1000)).toBe(true);
  });

  it("a reset link works once and ends every session", async () => {
    const id = await add();
    const token = await link(id);
    expect(await reset(token, "short")).toMatchObject({ ok: false, reason: "invalid", problem: { field: "next" } });
    const results = await Promise.all([reset(token), reset(token)]);
    expect(results.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(await reset(token)).toEqual({ ok: false, reason: "expired" });
    expect(await works(id, NEW)).toBe(true);
    expect(await valid(id, Date.now() - 5000)).toBe(false);
  });

  it("refuses expired, sign-in and made-up links, and disabled accounts", async () => {
    const id = await add();
    const admin = (await prisma.user.create({ data: { name: "A", email: `${randomUUID()}@${domain}`, passwordHash: "x", role: "ADMIN" } })).id;
    for (const bad of [await link(id, "reset", -1), await link(id, "sign-in"), generateLoginToken("reset").token, "x", null]) {
      expect(await reset(bad)).toEqual({ ok: false, reason: "expired" });
    }
    await setAccountDisabled({ actorId: admin, userId: id, disabled: true });
    expect(await reset(await link(id))).toEqual({ ok: false, reason: "expired" });
    expect(await works(id, "old")).toBe(true);
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: domain } } });
  });

  it("two changes at once: only one wins", async () => {
    const id = await add();
    const second = "another good password";
    const results = await Promise.all([change(id, 1), change(id, 2, { next: second, confirm: second })]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(await works(id, results[0] === null ? NEW : second)).toBe(true);
  });
});
