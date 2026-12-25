import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { sessionStillValid } from "./accounts";
import { changePassword, checkNewPassword } from "./change-password";
import { prisma } from "./prisma";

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
        data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: await bcrypt.hash("old", 4), role: "TENANT" },
      })
    ).id;
  const change = (userId: string, signedInAt: number, more = {}) =>
    changePassword({ userId, signedInAt, current: "old", next: NEW, confirm: NEW, ...more });
  const valid = (id: string, signedInAt: number) => sessionStillValid(id, "TENANT", { signedIn: true, signedInAt });
  const works = async (id: string, password: string) =>
    bcrypt.compare(password, (await prisma.user.findUniqueOrThrow({ where: { id } })).passwordHash);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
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

  it("two changes at once: only one wins", async () => {
    const id = await add();
    const second = "another good password";
    const results = await Promise.all([change(id, 1), change(id, 2, { next: second, confirm: second })]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(await works(id, results[0] === null ? NEW : second)).toBe(true);
  });
});
