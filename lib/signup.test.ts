import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requestSignup, startTrialCompany } from "@/app/signup/actions";
import SignupPage from "@/app/signup/page";
import StartPage from "@/app/signup/start/page";
import { checkSession } from "./accounts";
import { hashLoginToken } from "./login-link";
import { prisma } from "./prisma";
import { getManagerFilters } from "./property-access";
import { getSignup } from "./signup";

const { sendEmail, signIn, later } = vi.hoisted(() => ({ sendEmail: vi.fn(), signIn: vi.fn(), later: [] as (() => Promise<void>)[] }));
vi.mock("@/auth", () => ({ auth: async () => null, signIn }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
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

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const PASSWORD = "a few random words";

beforeEach(() => {
  vi.stubEnv("SIGNUP_ENABLED", "true");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  sendEmail.mockReset().mockResolvedValue({ sent: true });
  signIn.mockReset().mockResolvedValue(undefined);
  later.length = 0;
});

it("is closed unless it is turned on", async () => {
  for (const value of ["", "false", "1"]) {
    vi.stubEnv("SIGNUP_ENABLED", value);
    expect(() => SignupPage()).toThrow("404");
    await expect(StartPage({ searchParams: Promise.resolve({ token: "x" }) })).rejects.toThrow("404");
    expect(await requestSignup({}, form({ email: "a@x.test" }))).toMatchObject({ error: expect.stringContaining("aren't open") });
    expect(await startTrialCompany({}, form({ token: "x" }))).toMatchObject({ error: expect.stringContaining("aren't open") });
  }
  expect(later).toHaveLength(0);
});

it("needs agreement to the terms, also without the browser's check", async () => {
  for (const agree of ["", "false"]) {
    const reply = await requestSignup({}, form({ email: "a@x.test", agree }));
    expect(reply.ok).toBeUndefined();
    expect(Object.keys(reply.fieldErrors!)).toEqual(["agree"]);
  }
  expect(later).toHaveLength(0);
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("signing up (database)", () => {
  const tag = randomUUID().slice(0, 8);
  let next = 0;
  const newEmail = () => `s${next++}@${tag}.test`;
  const flush = async () => {
    for (const work of later.splice(0)) await work();
  };
  const ask = async (email: string) => {
    const reply = await requestSignup({}, form({ email, agree: "on" }));
    // Nothing is sent before the reply, or its speed would tell
    expect(sendEmail).not.toHaveBeenCalled();
    await flush();
    const mail = sendEmail.mock.calls.at(-1)?.[0];
    sendEmail.mockClear();
    return { reply, mail, token: mail?.text.match(/token=([\w-]+)/)?.[1] as string };
  };
  const start = (token: string, more: Record<string, string> = {}) =>
    startTrialCompany({}, form({ token, name: "Sam Owner", company: `Sam ${next} ${tag}`, next: PASSWORD, confirm: PASSWORD, ...more }));
  const page = async (token: string) => renderToStaticMarkup((await StartPage({ searchParams: Promise.resolve({ token }) })) as ReactNode);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "signup" } } });
    await prisma.signup.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("makes the company, its owner and a trial from the emailed link, once", async () => {
    const email = newEmail();
    const { reply, token } = await ask(email.toUpperCase());
    expect(reply).toEqual({ ok: true, values: { email } });
    // Opening the page, as a mail scanner does, uses nothing up
    for (let i = 0; i < 2; i++) expect(await page(token)).toContain(email);
    expect(await prisma.user.count({ where: { email } })).toBe(0);

    const bad = await start(token, { name: "", company: "x", next: "short" });
    expect(Object.keys(bad.fieldErrors!).sort()).toEqual(["company", "name", "next"]);
    expect(JSON.stringify(bad)).not.toContain("short");

    await expect(start(token, { company: `Sam's Homes ${tag}`, role: "ADMIN" })).rejects.toThrow("redirect /two-step");
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { company: { include: { plan: true, events: true } } } });
    expect(user).toMatchObject({ name: "Sam Owner", role: "MANAGER", company: { name: `Sam's Homes ${tag}`, ownerId: user.id, onlinePayments: false, plan: { status: "TRIAL", trialClosed: false } } });
    expect(Math.round((user.company!.plan!.trialEndsAt!.getTime() - Date.now()) / 86_400_000)).toBe(30);
    expect(user.company!.events.map((e) => [e.action, e.actorEmail]).sort()).toEqual([["CREATED", email], ["TRIAL_STARTED", email]]);
    expect(user.company!.events.find((e) => e.action === "CREATED")?.detail).toContain("agreed to the Terms and Privacy Policy of");
    expect(await bcrypt.compare(PASSWORD, user.passwordHash)).toBe(true);
    // Only their own, new company
    expect(await getManagerFilters(user.id)).toMatchObject({ companyId: user.companyId, limited: false });

    // Signed in like with an emailed link, and two-step login comes first
    const [provider, options] = signIn.mock.calls[0];
    expect(provider).toBe("email-link");
    expect(await prisma.loginToken.findUnique({ where: { tokenHash: hashLoginToken(options.token) } })).toMatchObject({ userId: user.id, usedAt: null });
    expect(await checkSession(user.id, "MANAGER", { twoStep: false, signedInAt: Date.now() })).toBe("pending");

    expect(await start(token)).toMatchObject({ error: expect.stringContaining("already used") });
    expect(await page(token)).toContain("Link not valid");
  });

  it("answers the same for an address that has an account, and tells it by email", async () => {
    const email = newEmail();
    const { token } = await ask(email);
    await expect(start(token)).rejects.toThrow("redirect");
    const { reply, mail } = await ask(email);
    expect(reply).toEqual({ ok: true, values: { email } });
    expect(mail.text).toContain("already has a PropManager account");
    expect(mail.text).not.toContain("token=");
    expect(await prisma.signup.count({ where: { email } })).toBe(0);
  });

  it("refuses links that are old, replaced or made up", async () => {
    const email = newEmail();
    const first = await ask(email);
    const second = await ask(email);
    expect(await getSignup(first.token)).toBeNull();
    expect(await getSignup(second.token)).toEqual({ email });
    await prisma.signup.update({ where: { email }, data: { expiresAt: new Date(0) } });
    for (const token of [first.token, second.token, "", "x", "a".repeat(43)]) expect(await start(token)).toMatchObject({ error: expect.stringContaining("expired") });
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("refuses a company name that is taken, and the link still works", async () => {
    const name = `Taken ${tag}`;
    await prisma.company.create({ data: { name } });
    const { token } = await ask(newEmail());
    expect((await start(token, { company: name.toUpperCase() })).fieldErrors?.company).toEqual([expect.stringContaining("already uses this name")]);
    await expect(start(token)).rejects.toThrow("redirect");
  });

  it("makes one company when the button is pressed twice at once", async () => {
    const email = newEmail();
    const { token } = await ask(email);
    const results = await Promise.allSettled(["a", "b", "c"].map((n) => start(token, { company: `Twice ${n} ${tag}` })));
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await prisma.company.count({ where: { name: { startsWith: "Twice", endsWith: tag } } })).toBe(1);
  });

  it("can't be used to flood a mailbox", async () => {
    const email = newEmail();
    for (let i = 0; i < 3; i++) expect((await ask(email)).reply.ok).toBe(true);
    expect((await ask(email)).reply.error).toContain("Too many");
    expect(later).toHaveLength(0);
  });
});
