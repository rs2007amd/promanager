import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SecuritySettings } from "@/app/manager/security/security-settings";
import { updatePassword } from "@/app/password-actions";
import { ChangePasswordCard } from "@/components/change-password-card";
import { checkSession } from "./accounts";
import { hasPassword } from "./change-password";
import { checkPasswordLogin } from "./password-login";
import { prisma } from "./prisma";
import { testCompany } from "./test-company";

const { signedIn } = vi.hoisted(() => ({ signedIn: { id: "", role: "MANAGER", signedInAt: 0 } }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }), signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {} }));

// Has its own tests, and this way of rendering can't wait for it
vi.mock("@/components/two-step-settings", () => ({ TwoStepSettings: () => null }));

const NEW = "a much better one";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const set = (next = NEW, confirm = next) => updatePassword({}, form({ next, confirm }));

it("asks for the current password only if there is one", () => {
  const card = (has: boolean) => renderToStaticMarkup(<ChangePasswordCard email="a@x.test" minLength={12} hasPassword={has} />);
  expect(card(true)).toContain("Current password");
  expect(card(false)).not.toContain("Current password");
  expect(card(false)).toContain("Set a password");
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("setting a first password (database)", () => {
  const domain = `${randomUUID()}.test`;
  const add = async (passwordHash = "") => {
    const user = await prisma.user.create({
      data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash, role: "MANAGER", companyId: await testCompany(domain) },
    });
    Object.assign(signedIn, { id: user.id, role: "MANAGER", signedInAt: Date.now() - 5000 });
    return { ...user, email: user.email! };
  };
  const hashOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).passwordHash;
  const login = (email: string, password: string) => checkPasswordLogin({ email, password, turnstileToken: null, ip: null });
  const page = async (id: string) => renderToStaticMarkup(await SecuritySettings({ userId: id, email: "a@x.test" }));

  beforeEach(() => void vi.stubEnv("TURNSTILE_SECRET_KEY", ""));
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: domain } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
    await prisma.$disconnect();
  });

  it("sets it without a current one, once, and ends other sessions", async () => {
    const { id, email } = await add();
    expect(await page(id)).toContain("Set a password");
    for (const guess of ["", NEW]) expect(await login(email, guess)).toEqual({ ok: false, reason: "invalid" });
    expect((await set("short")).fieldErrors?.next).toBeTruthy();
    expect((await set(NEW, "mistyped")).fieldErrors?.confirm).toBeTruthy();
    expect(await hasPassword(id)).toBe(false);

    expect(await set()).toMatchObject({ ok: true, message: expect.stringContaining("Password set") });
    expect(await login(email, NEW)).toMatchObject({ ok: true });
    const session = (signedInAt: number) => checkSession(id, "MANAGER", { twoStep: true, signedInAt });
    expect(await session(signedIn.signedInAt)).toBe("signed_in");
    expect(await session(signedIn.signedInAt + 1)).toBe("ended");
    expect(await page(id)).toContain("Current password");

    // From now on it takes the current one
    expect((await set("another good password")).error).toContain("already has a password");
    expect(await login(email, NEW)).toMatchObject({ ok: true });
  });

  it("never replaces a password when the form is changed by hand", async () => {
    const hash = await bcrypt.hash("old", 4);
    const { id } = await add(hash);
    expect(await page(id)).toContain("Current password");
    expect((await set()).error).toContain("already has a password");
    expect(await hashOf(id)).toBe(hash);
  });

  it("two at once: only one wins", async () => {
    const { id } = await add();
    const results = await Promise.all([set(), set("another good password")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await bcrypt.compare(results[0].ok ? NEW : "another good password", await hashOf(id))).toBe(true);
  });

  it("needs the second step of signing in", async () => {
    const { id } = await add();
    signedIn.role = "TWO_STEP_PENDING";
    await expect(set()).rejects.toThrow();
    expect(await hasPassword(id)).toBe(false);
  });

  it("the migration marks only accounts that joined by invitation and never chose one", async () => {
    const event = (user: { id: string; email: string }, action: "JOINED" | "CREATED") =>
      prisma.accountEvent.create({ data: { action, userId: user.id, userEmail: user.email, actorEmail: "o@x.test" } });
    const [invited, chose, byAdmin] = [await add("x"), await add("x"), await add("x")];
    await event(invited, "JOINED");
    await event(chose, "JOINED");
    await prisma.passwordChange.create({ data: { userId: chose.id, changedAt: new Date(), keptSignIn: new Date(-1) } });
    await event(byAdmin, "CREATED");

    // Only these three, because other tests use the same database
    const sql = readFileSync("prisma/migrations/20261228000000_mark_no_password/migration.sql", "utf8").trim().replace(/;$/, "");
    await prisma.$executeRawUnsafe(`${sql} AND u."id" IN ($1, $2, $3)`, invited.id, chose.id, byAdmin.id);
    expect(await Promise.all([invited, chose, byAdmin].map((u) => hasPassword(u.id)))).toEqual([false, true, true]);
  });
});
