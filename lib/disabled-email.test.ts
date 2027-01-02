import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requestLoginLink, requestPasswordReset } from "@/app/login/actions";
import { LOGIN_LINK_LIMIT, buildDisabledEmail } from "./login-link";
import { prisma } from "./prisma";
import { testCompany } from "./test-company";

const { sendEmail, later } = vi.hoisted(() => ({ sendEmail: vi.fn(), later: [] as (() => Promise<void>)[] }));
vi.mock("@/auth", () => ({ signIn: vi.fn() }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {}, CredentialsSignin: class extends Error {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("./email", () => ({ sendEmail }));

it("has no link, and keeps names from adding their own HTML", () => {
  for (const kind of ["sign-in", "reset"] as const) {
    const { text, html } = buildDisabledEmail({ name: "<b>Eve</b>", kind });
    expect(text + html).not.toMatch(/https?:|href|token/);
    expect(html).not.toContain("<b>Eve");
    expect(text).toContain("turned off");
  }
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("asking for a link (database)", () => {
  const domain = `${randomUUID()}.test`;
  const add = async (role: "MANAGER" | "TENANT", company = domain) =>
    prisma.user.create({ data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: "x", role, companyId: await testCompany(company) } });
  const disabled = async () => {
    const user = await add("TENANT");
    await prisma.accountState.create({ data: { userId: user.id, disabledAt: new Date() } });
    return user;
  };
  const ask = async (action: typeof requestLoginLink, email: string) => {
    const data = new FormData();
    data.set("email", email);
    const reply = await action(undefined, data);
    // Nothing may be sent before the reply, or its speed would tell
    expect(sendEmail).not.toHaveBeenCalled();
    for (const work of later.splice(0)) await work();
    return JSON.stringify(reply).replace(email, "");
  };
  const tokens = (userId: string) => prisma.loginToken.count({ where: { userId } });

  beforeEach(() => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    later.length = 0;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: domain } } });
    await prisma.$disconnect();
  });

  it.each([["sign-in", requestLoginLink], ["reset", requestPasswordReset]] as const)(
    "answers the same for every address, and tells a disabled account by email (%s)",
    async (_kind, action) => {
      const [active, off] = [await add("TENANT"), await disabled()];
      const expected = await ask(action, active.email!);
      expect(sendEmail.mock.calls[0][0].text).toContain("token=");
      expect(await tokens(active.id)).toBe(1);

      sendEmail.mockClear();
      expect(await ask(action, off.email!)).toBe(expected);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      const mail = sendEmail.mock.calls[0][0];
      expect(mail).toMatchObject({ to: off.email, subject: expect.stringContaining("turned off") });
      expect(mail.text + mail.html).not.toMatch(/https?:|token/);
      expect(await tokens(off.id)).toBe(0);

      sendEmail.mockClear();
      expect(await ask(action, `${randomUUID()}@${domain}`)).toBe(expected);
      expect(sendEmail).not.toHaveBeenCalled();
    }
  );

  it("also tells a manager of a disabled company, but its tenants still get a link", async () => {
    const company = `off ${domain}`;
    const [manager, tenant] = [await add("MANAGER", company), await add("TENANT", company)];
    await prisma.disabledCompany.create({ data: { companyId: manager.companyId! } });
    await ask(requestLoginLink, manager.email!);
    expect(sendEmail.mock.calls[0][0].subject).toContain("turned off");
    expect(await tokens(manager.id)).toBe(0);
    sendEmail.mockClear();
    await ask(requestLoginLink, tenant.email!);
    expect(sendEmail.mock.calls[0][0].text).toContain("token=");
  });

  it("can't be used to flood a mailbox, and doesn't count an email that failed", async () => {
    const email = (await disabled()).email!;
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    await ask(requestLoginLink, email);
    let sent = 0;
    let reply = "";
    for (let i = 0; i < 20 && !reply.includes("Too many"); i++) {
      sendEmail.mockClear();
      reply = await ask(requestLoginLink, email);
      sent += sendEmail.mock.calls.length;
    }
    expect(reply).toContain("Too many");
    expect(sent).toBe(LOGIN_LINK_LIMIT.max);
  });
});
