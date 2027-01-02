import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AccountPage from "@/app/admin/accounts/[id]/page";
import HistoryPage from "@/app/admin/history/page";
import AccountsPage from "@/app/admin/page";
import { joinAsTenant } from "@/app/join/actions";
import JoinPage from "@/app/join/page";
import JoinTwoStepPage from "@/app/join/two-step/page";
import LeasePage from "@/app/manager/leases/[id]/page";
import { addCharge, cancelCharge, createLease } from "@/app/manager/leases/actions";
import NewLeasePage from "@/app/manager/leases/new/page";
import LeasesPage from "@/app/manager/leases/page";
import DashboardPage from "@/app/manager/page";
import { cancelTenantInvite, createTenant, deleteTenant, sendPasswordReset, sendTenantInvitation, updateTenant } from "@/app/manager/tenants/actions";
import TenantPage from "@/app/manager/tenants/[id]/page";
import TenantsPage from "@/app/manager/tenants/page";
import { checkSession, setAccountDisabled } from "./accounts";
import { resetPassword } from "./change-password";
import { disableUnused } from "./disable-unused";
import { tellPaymentFailed } from "./failed-payment";
import { Prisma } from "./generated/prisma/client";
import { buildTenantHasAccountEmail, buildTenantInviteEmail } from "./invite-email";
import { hashLoginToken } from "./login-link";
import { checkPasswordLogin } from "./password-login";
import { prisma } from "./prisma";
import { getManagerFilters } from "./property-access";
import { sendReminders } from "./send-reminders";
import { getContact, getContacts, toContact } from "./tenant-contact";
import { acceptTenantInvitation, getTenantInvitation } from "./tenant-invites";

const { signedIn, sendEmail, signIn } = vi.hoisted(() => ({
  signedIn: { id: "", role: "MANAGER", name: "Pat", email: "" },
  sendEmail: vi.fn(),
  signIn: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { ...signedIn } }), signIn }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({}),
}));
vi.mock("./email", () => ({ sendEmail }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {} }));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const PASSWORD = "a few random words";
const show = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const search = (values: Record<string, string>) => ({ searchParams: Promise.resolve(values) });
const DAY = 86_400_000;

it("keeps names from adding their own HTML to the emails", () => {
  const about = { inviter: "<b>Eve</b>", company: "A & <i>B</i>" };
  for (const { html } of [buildTenantInviteEmail({ ...about, url: "https://x.test/join?token=a", days: 7 }), buildTenantHasAccountEmail(about)]) {
    expect(html).not.toMatch(/<b>Eve|<i>B/);
  }
});

it("makes links that don't work as any other kind", () => {
  expect(new Set((["sign-in", "reset", "invite", "join", "signup", "job"] as const).map((k) => hashLoginToken("t", k))).size).toBe(6);
});

it("knows what to call a tenant, and where to email them", () => {
  const user = (email: string | null, name = "", lastActiveAt: Date | null = null) => ({ user: { name, email, accountState: { disabledAt: null, lastActiveAt } } });
  const row = (over = {}) => ({ email: "new@x.test", invitedBy: "m@x.test", expiresAt: new Date(Date.now() + DAY), cancelledAt: null, ...over });
  const old = { expiresAt: new Date(0) };
  expect(toContact(user(null), row())).toMatchObject({ name: "new@x.test", email: "new@x.test", status: "INVITED", hasLogin: false });
  expect(toContact(user(null, "Ann"), row(old))).toMatchObject({ name: "Ann", email: "new@x.test", status: "INVITE_EXPIRED" });
  expect(toContact(user(null), row({ cancelledAt: new Date() }))).toMatchObject({ name: "new@x.test", email: null, status: "INVITE_CANCELLED", invitation: null });
  expect(toContact(user(null, "Ann"), null)).toMatchObject({ email: null, status: "NO_LOGIN" });
  expect(toContact(user("ann@x.test", "Ann"), null)).toMatchObject({ email: "ann@x.test", status: "JOINED", hasLogin: true, canBeInvited: true });
  // For an address the account had before, or someone who uses it by now
  expect(toContact(user("ann@x.test", "Ann"), row())).toMatchObject({ email: "ann@x.test", status: "JOINED", invitation: null });
  expect(toContact(user("new@x.test", "Ann", new Date()), row())).toMatchObject({ status: "JOINED", canBeInvited: false });
  expect(toContact(user("new@x.test", "Ann"), row())).toMatchObject({ status: "INVITED", hasLogin: true });
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("inviting tenants (database)", () => {
  const tag = randomUUID().slice(0, 8);
  let next = 0;
  const newEmail = () => `p${next++}@${tag}.test`;
  const addUser = (role: "ADMIN" | "MANAGER" | "TENANT", companyId: string | null) =>
    prisma.user.create({
      data: { name: `Person${next} ${tag}`, email: newEmail(), passwordHash: "x", role, companyId, ...(role === "TENANT" && { tenant: { create: {} } }) },
      include: { tenant: true },
    });

  async function build(letter: string) {
    const company = await prisma.company.create({ data: { name: `Inv${letter} ${tag}`, onlinePayments: true } });
    const manager = await addUser("MANAGER", company.id);
    const property = await prisma.property.create({
      data: {
        name: `Home${letter} ${tag}`, address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House", companyId: company.id,
        units: { create: Array.from({ length: 6 }, (_, i) => ({ unitNumber: String(i), bedrooms: 1, bathrooms: 1, monthlyRent: 900 })) },
      },
      include: { units: true },
    });
    return { company, manager, property };
  }
  type World = Awaited<ReturnType<typeof build>>;
  let a: World, b: World;
  let admin: { id: string };

  const as = (user: { id: string }, role = "MANAGER") => Object.assign(signedIn, { id: user.id, role });
  const mailsTo = (email: string) => sendEmail.mock.calls.map(([m]) => m).filter((m) => m.to === email);
  const tokenFor = (email: string) => new URL(mailsTo(email).at(-1).text.match(/https?:\S+\/join\S+/)[0]).searchParams.get("token")!;
  const tenantAt = (email: string) => prisma.tenant.findFirstOrThrow({ where: { invitation: { email } }, include: { user: true, invitation: true } });
  const invite = (email: string, more: Record<string, string> = {}) => createTenant({}, form({ how: "invite", email, name: "", phone: "", ...more }));
  const invited = async (more?: Record<string, string>) => {
    const email = newEmail();
    expect(await invite(email, more)).toEqual({ ok: true, message: `Invitation sent to ${email}.` });
    const { id, userId } = await tenantAt(email);
    return { email, id, userId, token: tokenFor(email) };
  };
  const person = { name: "Ann Lee", phone: null, password: PASSWORD };
  const accept = (token: string) => acceptTenantInvitation({ token, ...person });
  const join = (token: string, more: Record<string, string> = {}) =>
    joinAsTenant({}, form({ token, name: "Ann Lee", phone: "(614) 555-1234", next: PASSWORD, confirm: PASSWORD, ...more }));
  const expire = (tenantId: string) => prisma.tenantInvitation.update({ where: { tenantId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const history = async (userId: string) => (await prisma.accountEvent.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((e) => e.action);
  const login = (email: string, password: string) => checkPasswordLogin({ email, password, turnstileToken: null, ip: null });
  const today = () => new Date().toISOString().slice(0, 10);
  let unit = 0;
  const giveLease = async (tenantId: string) => {
    const values = { tenantId, unitId: a.property.units[unit++].id, startDate: today(), endDate: "2099-01-01", rentAmount: "900", securityDeposit: "0", dueDay: "1" };
    await expect(createLease({}, form(values))).rejects.toThrow("redirect /manager/leases/");
    return prisma.lease.findFirstOrThrow({ where: { tenantId }, include: { payments: true } });
  };
  const charge = (leaseId: string) => addCharge(leaseId, {}, form({ description: "Lock change", amount: "75", dueDate: today() }));

  beforeAll(async () => {
    a = await build("A");
    b = await build("B");
    admin = await addUser("ADMIN", null);
  });
  beforeEach(async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    signIn.mockReset().mockResolvedValue(undefined);
    as(a.manager);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    const company = { name: { endsWith: tag } };
    await prisma.payment.deleteMany({ where: { lease: { unit: { property: { company } } } } });
    await prisma.lease.deleteMany({ where: { unit: { property: { company } } } });
    await prisma.property.deleteMany({ where: { company } });
    await prisma.accountEvent.deleteMany({ where: { OR: [{ user: { company } }, { userEmail: { endsWith: `${tag}.test` } }] } });
    await prisma.user.deleteMany({ where: { OR: [{ company }, { email: { endsWith: `${tag}.test` } }] } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("invites with only an address, and the tenant fills in the rest", async () => {
    const { email, id, userId, token } = await invited();
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ name: "", email: null, passwordHash: "", role: "TENANT", companyId: a.company.id });
    expect((await tenantAt(email)).invitation!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * DAY);
    expect(mailsTo(email)[0].text).toContain(a.company.name);
    // The browser shows it as a day in the viewer's time zone
    const { expiresAt } = (await tenantAt(email)).invitation!;
    expect(await show(TenantPage(params(id)))).toMatch(new RegExp(`works until <time dateTime="${expiresAt.toISOString()}">`, "i"));
    for (const html of [await show(TenantsPage()), await show(TenantPage(params(id)))]) {
      expect(html).toContain(email);
      expect(html).toContain(">Invited<");
      expect(html).not.toContain("Send password reset email");
    }
    // Nothing to sign in to yet
    expect(await login(email, "")).toEqual({ ok: false, reason: "invalid" });
    expect(await sendPasswordReset(id, {})).toMatchObject({ error: expect.stringContaining("no login") });

    expect(await show(JoinPage(search({ token })))).toContain(email);
    // Typing mistakes don't use up the link
    expect((await join(token, { next: "short", name: "" })).fieldErrors).toMatchObject({ next: expect.anything(), name: expect.anything() });
    expect((await join(token, { phone: "12" })).fieldErrors?.phone).toBeTruthy();
    await expect(join(token)).rejects.toThrow("redirect /join/two-step");
    expect(signIn).toHaveBeenCalledWith("email-link", { token: expect.any(String), redirect: false });
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id }, include: { user: true, invitation: true } })).toMatchObject({
      phone: "+16145551234", invitation: null, user: { name: "Ann Lee", email },
    });
    expect(await login(email, PASSWORD)).toMatchObject({ ok: true });
    expect(await checkSession(userId, "TENANT", { twoStep: false, signedInAt: Date.now() })).toBe("signed_in");

    // Once only
    expect(await join(token)).toMatchObject({ error: expect.stringContaining("already used") });
    expect(await show(JoinPage(search({ token })))).toContain("Invitation not valid");
    expect(await history(userId)).toEqual(["INVITED", "JOINED"]);
    const page = await show(TenantPage(params(id)));
    expect(page).toContain("accepted the invitation and joined");
    expect(page).toContain("Send password reset email");
    expect(page).not.toContain(">Invited<");
  });

  it("shows what the manager filled in, and two at once can't both accept", async () => {
    const { token, userId } = await invited({ name: "Bob Ray", phone: "614 555 1234" });
    expect(await getTenantInvitation(token)).toMatchObject({ name: "Bob Ray", phone: "+16145551234", company: a.company.name });
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await history(userId)).toEqual(["INVITED", "JOINED"]);
  });

  it("shows an expired invitation with Resend, which makes a new link", async () => {
    const { email, id, userId, token } = await invited();
    await expire(id);
    expect(await accept(token)).toEqual({ ok: false, reason: "expired" });
    for (const html of [await show(TenantsPage()), await show(TenantPage(params(id)))]) {
      expect(html).toContain("Invitation expired");
      expect(html).toContain("Resend");
    }
    expect(await show(TenantPage(params(id)))).toContain("with another company, they can");
    expect(await sendTenantInvitation(id, {})).toMatchObject({ ok: true });
    expect(await show(TenantPage(params(id)))).not.toContain("Invitation expired");
    expect(await accept(token)).toEqual({ ok: false, reason: "expired" });
    expect(await accept(tokenFor(email))).toMatchObject({ ok: true });
    expect(await history(userId)).toEqual(["INVITED", "INVITE_RESENT", "JOINED"]);
  });

  it("cancels, after which the link and the emails stop, and can invite again", async () => {
    const { email, id, userId, token } = await invited();
    expect(await cancelTenantInvite(id, {})).toEqual({ ok: true });
    expect(await cancelTenantInvite(id, {})).toMatchObject({ error: expect.any(String) });
    expect(await accept(token)).toEqual({ ok: false, reason: "expired" });
    expect(await getContact(id)).toMatchObject({ name: email, email: null, status: "INVITE_CANCELLED" });
    const other = newEmail();
    expect(await sendTenantInvitation(id, {}, form({ email: other }))).toMatchObject({ ok: true });
    expect(await accept(tokenFor(other))).toMatchObject({ ok: true });
    expect(await history(userId)).toEqual(["INVITED", "INVITE_CANCELLED", "INVITED", "JOINED"]);
  });

  it("shows a cancelled invitation's address once, in grey, and never as 'No email'", async () => {
    const plain = await invited();
    const named = await invited({ name: `Ann ${tag}` });
    const lease = await giveLease(plain.id);
    const count = (html: string, text: string) => html.split(`>${text}<`).length - 1;
    const grey = (html: string, email: string) => new RegExp(`class="[^"]*text-muted[^"]*"[^>]*>${email}<`).test(html);
    const pages = async ({ id, userId, email }: typeof plain) => {
      as(a.manager);
      const manager = [await show(TenantsPage()), await show(TenantPage(params(id)))];
      if (id === plain.id) manager.push(await show(LeasePage(params(lease.id))));
      as(admin, "ADMIN");
      return [...manager, await show(AccountsPage(search({ q: email }))), await show(AccountPage(params(userId)))];
    };
    for (const html of await pages(plain)) {
      expect(grey(html, plain.email)).toBe(false);
      expect(html).toContain(">Invited<");
    }
    expect((await pages(plain))[4]).not.toContain("No email");

    as(a.manager);
    for (const { id } of [plain, named]) expect(await cancelTenantInvite(id, {})).toEqual({ ok: true });
    expect(await getContact(plain.id)).toMatchObject({ name: plain.email, email: null, subtitle: null, greyName: true });
    expect(await getContact(named.id)).toMatchObject({ email: null, subtitle: named.email, greyName: false });
    for (const who of [plain, named]) {
      const all = await pages(who);
      for (const [i, html] of all.entries()) {
        // The admin's page has it in the history too, below the title
        const top = i === all.length - 1 ? html.split("<section")[0] : html;
        expect([i, count(top, who.email), grey(top, who.email)]).toEqual([i, 1, true]);
        expect(html).toContain("Invitation cancelled");
        // The list can have others, who were added without an address
        if (i > 0) expect(html).not.toContain("No email");
      }
    }
  });

  it("changes the address, and the link to the first one stops working", async () => {
    const { id, token } = await invited();
    const right = newEmail();
    expect(await sendTenantInvitation(id, {}, form({ email: "nonsense" }))).toHaveProperty("fieldErrors.email");
    expect(await sendTenantInvitation(id, {}, form({ email: right }))).toMatchObject({ ok: true });
    expect(await accept(token)).toMatchObject({ ok: false });
    expect(await accept(tokenFor(right))).toMatchObject({ ok: true });
  });

  it("looks the same for an address that has an account, and tells that person instead", async () => {
    const theirs = await addUser("TENANT", b.company.id);
    for (const email of [theirs.email!, b.manager.email!]) {
      const { id, userId } = await (async () => {
        expect(await invite(email)).toEqual({ ok: true, message: `Invitation sent to ${email}.` });
        return tenantAt(email);
      })();
      const [mail] = mailsTo(email);
      expect(mail.text).toContain("already has a PropManager account");
      expect(mail.text).not.toContain("/join");
      const unknown = await invited();
      const page = async (tenantId: string, at: string) => (await show(TenantPage(params(tenantId)))).replaceAll(at, "X").replaceAll(tenantId, "ID").replace(/<time.*?<\/time>/g, "");
      expect(await page(id, email)).toBe(await page(unknown.id, unknown.email));
      expect(await page(id, email)).toContain("with another company, they can");
      expect(await history(userId)).toEqual(["INVITED"]);
    }
    expect(await prisma.user.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ email: theirs.email, companyId: b.company.id, passwordHash: "x" });
  });

  it("deletes an invited tenant without touching the account that has the address", async () => {
    // One of each at the other company: its owner, and a tenant
    const owner = await addUser("MANAGER", b.company.id);
    const theirs = await addUser("TENANT", b.company.id);
    await prisma.company.update({ where: { id: b.company.id }, data: { ownerId: owner.id } });
    for (const { id: userId } of [owner, theirs]) {
      await prisma.accountState.create({ data: { userId, lastActiveAt: new Date() } });
      await prisma.passwordChange.create({ data: { userId, changedAt: new Date(), keptSignIn: new Date() } });
      await prisma.loginToken.create({ data: { userId, tokenHash: `keep-${userId}`, expiresAt: new Date(Date.now() + DAY) } });
      await prisma.accountEvent.create({ data: { action: "JOINED", userId, userEmail: "x", actorEmail: "x" } });
    }
    const snapshot = async () => ({
      company: await prisma.company.findUniqueOrThrow({ where: { id: b.company.id }, include: { plan: true, properties: true } }),
      people: await prisma.user.findMany({
        where: { companyId: b.company.id },
        orderBy: { id: "asc" },
        include: { tenant: true, accountState: true, passwordChange: true, loginTokens: true, twoStep: true, events: true, companiesOwned: true, managerLimit: true, propertyAccess: true },
      }),
    });
    const before = await snapshot();
    expect(before.people.length).toBeGreaterThanOrEqual(3);

    for (const { email } of [owner, theirs]) {
      // Whether the page knew of a login or not, and after cancelling too
      for (const [hadLogin, cancel] of [[false, false], [true, false], [false, true]]) {
        as(a.manager);
        expect(await invite(email!)).toMatchObject({ ok: true });
        const { id, userId } = await tenantAt(email!);
        expect([owner.id, theirs.id]).not.toContain(userId);
        const page = await show(TenantPage(params(id)));
        expect(page).toContain("no PropManager account is deleted");
        expect(page).not.toContain("their login");
        if (cancel) await cancelTenantInvite(id, {});
        await expect(deleteTenant(id, hadLogin, {})).rejects.toThrow("redirect /manager/tenants");
        expect(await prisma.user.count({ where: { id: userId } })).toBe(0);
        expect(await prisma.tenantInvitation.count({ where: { tenantId: id } })).toBe(0);
        expect(await snapshot()).toEqual(before);
      }
    }
  });

  it("only speaks of deleting a login when there is one", async () => {
    const { id, token } = await invited();
    const name = `Gus ${randomUUID()}`;
    await createTenant({}, form({ how: "without", name, phone: "", email: "" }));
    const without = await prisma.tenant.findFirstOrThrow({ where: { user: { name } } });
    const expectNone = async (tenantId: string, badge: string) => {
      const html = await show(TenantPage(params(tenantId)));
      expect(html).toContain(badge);
      expect(html).toContain("no PropManager account is deleted");
      expect(html).not.toContain("and their login");
    };
    await expectNone(without.id, "No login");
    await expectNone(id, "Invited");
    await expire(id);
    await expectNone(id, "Invitation expired");
    await cancelTenantInvite(id, {});
    await expectNone(id, "cancelled");
    expect(await sendTenantInvitation(id, {})).toMatchObject({ ok: true });
    expect(await accept(token)).toMatchObject({ ok: false });
    expect(await accept(tokenFor((await prisma.tenantInvitation.findUniqueOrThrow({ where: { tenantId: id } })).email))).toMatchObject({ ok: true });
    expect(await show(TenantPage(params(id)))).toContain("Deletes the tenant and their login");
  });

  it("doesn't delete a login made after the page was opened", async () => {
    const { id, userId, token } = await invited();
    expect(await accept(token)).toMatchObject({ ok: true });
    as(a.manager);
    expect(await deleteTenant(id, false, {})).toMatchObject({ error: expect.stringContaining("Reload") });
    expect(await prisma.user.count({ where: { id: userId } })).toBe(1);
    expect(await show(TenantPage(params(id)))).toContain("Deletes the tenant and their login");
    await expect(deleteTenant(id, true, {})).rejects.toThrow("redirect /manager/tenants");
    expect(await prisma.user.count({ where: { id: userId } })).toBe(0);
  });

  it("says so only for a tenant this manager can see", async () => {
    const mine = await addUser("TENANT", a.company.id);
    expect((await invite(mine.email!)).fieldErrors?.email).toEqual([expect.stringContaining(mine.name)]);
    const { email } = await invited({ name: "Cleo Day" });
    expect((await invite(email)).fieldErrors?.email).toEqual([expect.stringContaining("Cleo Day")]);

    const limited = await addUser("MANAGER", a.company.id);
    await prisma.managerLimit.create({ data: { userId: limited.id } });
    as(limited);
    expect(await invite(mine.email!)).toEqual({ ok: true, message: `Invitation sent to ${mine.email}.` });
    expect(mailsTo(mine.email!)[0].text).not.toContain("/join");
  });

  it("refuses to accept if the address got an account since", async () => {
    const { email, token, id } = await invited();
    await prisma.user.create({ data: { name: "Else", email, passwordHash: "x", role: "TENANT", companyId: b.company.id } });
    expect(await accept(token)).toEqual({ ok: false, reason: "has_account" });
    expect(await getContact(id)).toMatchObject({ status: "INVITED" });
  });

  it("keeps other companies and limited managers out", async () => {
    const { id, email } = await invited();
    const limited = await addUser("MANAGER", a.company.id);
    await prisma.managerLimit.create({ data: { userId: limited.id } });
    const before = await prisma.tenantInvitation.findUnique({ where: { tenantId: id } });
    for (const who of [b.manager, limited]) {
      as(who);
      expect(await sendTenantInvitation(id, {}, form({ email: newEmail() }))).toMatchObject({ error: "Tenant not found." });
      expect(await cancelTenantInvite(id, {})).toMatchObject({ error: expect.any(String) });
      expect(await updateTenant(id, {}, form({ name: "Bad", phone: "" }))).toMatchObject({ error: "Tenant not found." });
      expect(await show(TenantsPage())).not.toContain(email);
    }
    expect(await prisma.tenantInvitation.findUnique({ where: { tenantId: id } })).toEqual(before);
    for (const role of ["TENANT", "ADMIN", "TWO_STEP_PENDING"]) {
      as(a.manager, role);
      await expect(invite(newEmail())).rejects.toThrow("Forbidden");
    }

    // A limited manager can invite, and sees who they invited
    as(limited);
    const own = await invited();
    expect(await show(TenantsPage())).toContain(own.email);
    expect((await getManagerFilters(limited.id)).limited).toBe(true);
    expect(await sendTenantInvitation(own.id, {})).toMatchObject({ ok: true });
  });

  it("gives a lease and charges before they accept, and emails the invited address", async () => {
    const { email, id, token } = await invited();
    expect(await show(NewLeasePage(search({ tenant: id })))).toContain(`Invitation sent to ${email}`);
    const lease = await giveLease(id);
    expect(await charge(lease.id)).toMatchObject({ message: expect.stringContaining("We emailed the tenant") });
    const only = { id: a.company.id };
    const reminded = async () => {
      sendEmail.mockClear();
      await prisma.reminderLog.deleteMany({ where: { payment: { leaseId: lease.id } } });
      const result = await sendReminders(new Date(), only);
      return { mails: mailsTo(email), result };
    };
    const news = mailsTo(email).at(-1);
    expect(news.text).toContain("Lock change");
    // No link to a page they can't open yet
    expect(news.text).not.toContain("/tenant/payments");
    expect(news.text).toContain("invitation we emailed you");
    const first = await reminded();
    expect(first.mails.length).toBeGreaterThan(0);
    for (const m of first.mails) {
      expect(m.text + m.html).not.toContain("/tenant/payments");
      expect(m.text).not.toContain("null");
    }
    const pages = [() => show(LeasesPage()), () => show(LeasePage(params(lease.id)))];
    for (const page of pages) expect(await page()).toContain(email);
    await prisma.payment.updateMany({ where: { leaseId: lease.id }, data: { dueDate: new Date(Date.now() - 5 * DAY) } });
    expect(await show(DashboardPage())).toContain(email);

    // Expired: still told. Cancelled: not any more, and the manager hears that.
    await expire(id);
    expect((await reminded()).mails.length).toBeGreaterThan(0);
    await cancelTenantInvite(id, {});
    const last = await reminded();
    expect(last.mails).toEqual([]);
    expect(last.result.noAddress).toBeGreaterThan(0);
    expect(await charge(lease.id)).toMatchObject({ message: expect.stringContaining("couldn't email the tenant") });
    const oneOff = await prisma.payment.findFirstOrThrow({ where: { leaseId: lease.id, periodMonth: null } });
    expect(await cancelCharge(oneOff.id, {})).toEqual({ ok: true });
    expect(await show(LeasePage(params(lease.id)))).toContain("couldn&#x27;t email the tenant about this");

    // Accepting keeps the lease, and the links come back
    expect(token).toBeTruthy();
    await sendTenantInvitation(id, {});
    expect(await accept(tokenFor(email))).toMatchObject({ ok: true });
    expect((await prisma.lease.findUniqueOrThrow({ where: { id: lease.id } })).tenantId).toBe(id);
    expect((await reminded()).mails[0].text).toContain("/tenant/payments");
  });

  it("goes back to the new lease after inviting from there", async () => {
    const email = newEmail();
    await expect(invite(email, { next: "lease" })).rejects.toThrow("redirect /manager/leases/new?tenant=");
    await expect(createTenant({}, form({ how: "without", name: "Dee", phone: "", next: "lease" }))).rejects.toThrow("redirect /manager/leases/new?tenant=");
    // Someone else's tenant isn't shown
    as(b.manager);
    expect(await show(NewLeasePage(search({ tenant: (await tenantAt(email)).id })))).not.toContain(email);
  });

  it("adds a tenant without inviting them, and can invite them later", async () => {
    const name = `Gus ${tag}`;
    expect(await createTenant({}, form({ how: "without", name: "", phone: "" }))).toHaveProperty("fieldErrors.name");
    expect(await createTenant({}, form({ how: "without", name, phone: "" }))).toMatchObject({ ok: true, message: expect.stringContaining("without a login") });
    expect(sendEmail).not.toHaveBeenCalled();
    const tenant = await prisma.tenant.findFirstOrThrow({ where: { user: { name } } });
    expect(await getContact(tenant.id)).toMatchObject({ name, email: null, status: "NO_LOGIN" });
    for (const html of [await show(TenantsPage()), await show(TenantPage(params(tenant.id)))]) expect(html).toContain("No login");

    const lease = await giveLease(tenant.id);
    expect(await charge(lease.id)).toMatchObject({ message: expect.stringContaining("please tell them") });
    await prisma.payment.updateMany({ where: { leaseId: lease.id, periodMonth: { not: null } }, data: { stripeSessionId: `cs_${tag}` } });
    await tellPaymentFailed(`cs_${tag}`);
    expect(sendEmail.mock.calls.map(([m]) => m.to)).toEqual([a.manager.email]);

    expect(await updateTenant(tenant.id, {}, form({ name: "", phone: "" }))).toHaveProperty("fieldErrors.name");
    // An address in the form is ignored: that takes an invitation
    expect(await updateTenant(tenant.id, {}, form({ name: `${name} Jr`, phone: "", email: newEmail() }))).toEqual({ ok: true });
    expect(await getContact(tenant.id)).toMatchObject({ name: `${name} Jr`, email: null });
    expect(await sendTenantInvitation(tenant.id, {})).toMatchObject({ error: "Enter an email address." });
    const email = newEmail();
    expect(await sendTenantInvitation(tenant.id, {}, form({ email }))).toMatchObject({ ok: true });
    expect(await accept(tokenFor(email))).toMatchObject({ ok: true });
  });

  it("invites an existing tenant who never signed in, which replaces the temporary password", async () => {
    const old = await addUser("TENANT", a.company.id);
    const id = old.tenant!.id;
    await prisma.user.update({ where: { id: old.id }, data: { passwordHash: await bcrypt.hash("temporary one", 4) } });
    expect(await show(TenantPage(params(id)))).toContain("Send invitation");
    // Always at the address of the account, whatever the form says
    const other = newEmail();
    expect(await sendTenantInvitation(id, {}, form({ email: other }))).toMatchObject({ ok: true });
    expect(mailsTo(other)).toEqual([]);
    expect(await login(old.email!, "temporary one")).toMatchObject({ ok: true });
    const token = tokenFor(old.email!);
    expect(await accept(token)).toMatchObject({ ok: true });
    expect(await login(old.email!, "temporary one")).toMatchObject({ ok: false });
    expect(await login(old.email!, PASSWORD)).toMatchObject({ ok: true });
    expect(await sendTenantInvitation(id, {})).toMatchObject({ error: expect.stringContaining("uses their account already") });
    expect(await show(TenantPage(params(id)))).not.toContain("Send invitation");
  });

  it("emails a tenant a link to choose a new password, and the manager never sees one", async () => {
    const old = "the old password";
    const add = async (company = a) => {
      const user = await addUser("TENANT", company.company.id);
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(old, 4) } });
      return { id: user.tenant!.id, userId: user.id, email: user.email! };
    };
    const resetToken = (email: string) => new URL(mailsTo(email).at(-1).text.match(/https?:\S+\/login\/reset\S+/)[0]).searchParams.get("token")!;
    const choose = (token: string) => resetPassword({ token, next: PASSWORD, confirm: PASSWORD });
    const t = await add();
    const html = await show(TenantPage(params(t.id)));
    expect(html).toContain("Send password reset email");
    expect(html).not.toMatch(/temporary password\./);

    const sent = await sendPasswordReset(t.id, {});
    expect(sent).toEqual({ ok: true, message: `Password reset email sent to ${t.email}. The link works once, for 24 hours.` });
    const first = resetToken(t.email);
    expect(JSON.stringify(sent)).not.toContain(first);
    expect(mailsTo(t.email)[0].text).toContain(`from ${a.company.name} sent you this link`);
    // Nothing changes until they use it, and only the newest one works
    expect(await login(t.email, old)).toMatchObject({ ok: true });
    await sendPasswordReset(t.id, {});
    const second = resetToken(t.email);
    expect(await choose(first)).toMatchObject({ ok: false });
    // An email that fails doesn't end the link they have
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await sendPasswordReset(t.id, {})).toMatchObject({ error: expect.stringContaining("couldn't be sent") });
    const { expiresAt } = await prisma.loginToken.findUniqueOrThrow({ where: { tokenHash: hashLoginToken(second, "reset") } });
    expect(Math.round((expiresAt.getTime() - Date.now()) / 3_600_000)).toBe(24);
    const before = Date.now() - 1000;
    expect(await choose(second)).toMatchObject({ ok: true });
    expect(await choose(second)).toMatchObject({ ok: false });
    expect(await login(t.email, old)).toMatchObject({ ok: false });
    expect(await login(t.email, PASSWORD)).toMatchObject({ ok: true });
    expect(await checkSession(t.userId, "TENANT", { twoStep: false, signedInAt: before })).toBe("ended");

    // A corrected address ends the link that went to the wrong one
    as(a.manager);
    await sendPasswordReset(t.id, {});
    const wrong = resetToken(t.email);
    expect(await updateTenant(t.id, {}, form({ name: "Same", email: t.email, phone: "" }))).toMatchObject({ ok: true });
    expect(await prisma.loginToken.count({ where: { userId: t.userId, usedAt: null } })).toBe(1);
    expect(await updateTenant(t.id, {}, form({ name: "Same", email: newEmail(), phone: "" }))).toMatchObject({ ok: true });
    expect(await choose(wrong)).toMatchObject({ ok: false });

    // Not for another company's tenant, or one whose account is turned off
    sendEmail.mockClear();
    const foreign = await add(b);
    expect(await sendPasswordReset(foreign.id, {})).toEqual({ error: "Tenant not found." });
    const off = await add();
    await prisma.accountState.create({ data: { userId: off.userId, disabledAt: new Date() } });
    expect(await sendPasswordReset(off.id, {})).toMatchObject({ error: expect.stringContaining("turned off") });
    expect(sendEmail).not.toHaveBeenCalled();
    // At most five a day
    const many = await add();
    for (let i = 0; i < 5; i++) expect(await sendPasswordReset(many.id, {})).toMatchObject({ ok: true });
    expect(await sendPasswordReset(many.id, {})).toMatchObject({ error: expect.stringContaining("Too many") });
  });

  it("stops an existing tenant's link once they sign in or their address changes", async () => {
    for (const change of [
      (u: { id: string }) => checkSession(u.id, "TENANT", { twoStep: false, signedInAt: Date.now() }),
      (u: { id: string; tenantId: string }) => updateTenant(u.tenantId, {}, form({ name: "Moved", email: newEmail(), phone: "" })),
    ]) {
      const old = await addUser("TENANT", a.company.id);
      const id = old.tenant!.id;
      expect(await sendTenantInvitation(id, {})).toMatchObject({ ok: true });
      await change({ id: old.id, tenantId: id });
      expect(await accept(tokenFor(old.email!))).toEqual({ ok: false, reason: "expired" });
      expect(await getContact(id)).toMatchObject({ status: "JOINED" });
    }
  });

  it("stops while the company or the account is disabled", async () => {
    const { token, userId } = await invited();
    const company = { companyId: a.company.id };
    await prisma.disabledCompany.create({ data: company });
    expect(await accept(token)).toMatchObject({ ok: false });
    await prisma.disabledCompany.delete({ where: company });
    expect(await setAccountDisabled({ actorId: admin.id, userId, disabled: true })).toBe("ok");
    expect(await accept(token)).toMatchObject({ ok: false });
    await setAccountDisabled({ actorId: admin.id, userId, disabled: false });
    expect(await accept(token)).toMatchObject({ ok: true });
  });

  it("limits invitations to one address", async () => {
    const { email, id } = await invited();
    for (let i = 0; i < 4; i++) expect(await sendTenantInvitation(id, {})).toMatchObject({ ok: true });
    expect(await sendTenantInvitation(id, {})).toMatchObject({ error: expect.stringContaining("Too many") });
    expect(await accept(tokenFor(email))).toMatchObject({ ok: true });
  });

  it("undoes everything when the email can't be sent", async () => {
    const email = newEmail();
    const people = () => prisma.user.count({ where: { companyId: a.company.id } });
    const before = await people();
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await invite(email)).toMatchObject({ error: expect.stringContaining("couldn't be sent") });
    expect(await prisma.tenantInvitation.count({ where: { email } })).toBe(0);
    expect(await prisma.accountEvent.count({ where: { userEmail: email } })).toBe(0);
    expect(await people()).toBe(before);

    // An earlier link goes on working
    const { id, token, userId } = await invited();
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await sendTenantInvitation(id, {})).toMatchObject({ error: expect.any(String) });
    expect(await history(userId)).toEqual(["INVITED"]);
    expect(await accept(token)).toMatchObject({ ok: true });
  });

  it("shows admins who was invited, and never warns or disables someone without an account", async () => {
    const { email, id, userId } = await invited();
    as(admin, "ADMIN");
    const list = await show(AccountsPage(search({ q: email })));
    expect(list).toContain(userId);
    expect(list).toContain("Invited");
    expect(await show(AccountPage(params(userId)))).toContain(email);
    expect(await show(HistoryPage())).toContain(`${a.company.name}, as a tenant`);

    await prisma.user.update({ where: { id: userId }, data: { createdAt: new Date(0) } });
    sendEmail.mockClear();
    await disableUnused(new Date(Date.now() + 1000 * DAY), { id: userId });
    expect(mailsTo(email)).toEqual([]);
    as(a.manager);
    await expect(deleteTenant(id, false, {})).rejects.toThrow("redirect /manager/tenants");
    expect(await prisma.tenantInvitation.count({ where: { tenantId: id } })).toBe(0);
  });

  it("offers two-step login right after joining, and only then", async () => {
    const { email, token, userId } = await invited();
    await accept(token);
    Object.assign(signedIn, { id: userId, role: "TENANT", email });
    vi.stubEnv("AUTH_SECRET", "test");
    expect(await show(JoinTwoStepPage())).toContain("Skip for now");
    await prisma.passwordChange.update({ where: { userId }, data: { changedAt: new Date(Date.now() - 3_600_000) } });
    await expect(JoinTwoStepPage()).rejects.toThrow("redirect /");
  });

  it("lets only tenants be without an address", async () => {
    await expect(prisma.user.create({ data: { name: "M", email: null, passwordHash: "", role: "MANAGER", companyId: a.company.id } })).rejects.toThrow();
  });

  it("works as before until the migration has run", async () => {
    const error = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "x" });
    const old = await addUser("TENANT", a.company.id);
    const table = vi.spyOn(prisma.tenantInvitation, "findMany").mockRejectedValue(error("P2021"));
    expect((await getContacts([old.tenant!.id])).get(old.tenant!.id)).toMatchObject({ email: old.email, status: "JOINED" });
    table.mockRestore();
    for (const code of ["P2021", "P2011"]) {
      const spy = vi.spyOn(prisma, "$transaction").mockRejectedValue(error(code));
      expect(await invite(newEmail())).toMatchObject({ error: expect.stringContaining("still being updated") });
      spy.mockRestore();
    }
  });
});
