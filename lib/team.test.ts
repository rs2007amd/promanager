import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { changeProperties, changeAccount } from "@/app/admin/accounts/actions";
import CompanyTeamPage from "@/app/admin/companies/[id]/page";
import { updateCompany } from "@/app/admin/companies/actions";
import HistoryPage from "@/app/admin/history/page";
import { joinCompany } from "@/app/invite/actions";
import InvitePage from "@/app/invite/page";
import ManagerLayout from "@/app/manager/layout";
import { sharePropertyWithManager } from "@/app/manager/properties/actions";
import TeamPage from "@/app/manager/team/page";
import { cancelInvite, removeTeamManager, sendAgain, sendInvitation } from "@/app/team-actions";
import { checkSession } from "./accounts";
import { Prisma } from "./generated/prisma/client";
import { buildInviteEmail } from "./invite-email";
import { hashLoginToken } from "./login-link";
import { prisma } from "./prisma";
import { getManagerProperties, getPropertyCreator, getShareChoices } from "./property-access";
import { acceptInvitation, getInvitation, inviteManager, removeFromCompany } from "./team";

const { signedIn, sendEmail, signIn } = vi.hoisted(() => ({
  signedIn: { id: "", role: "MANAGER", name: "Pat" },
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
  usePathname: () => "/manager",
}));
vi.mock("./email", () => ({ sendEmail }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {} }));

const form = (values: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const v of [value].flat()) data.append(key, v);
  return data;
};
const PASSWORD = "a few random words";
const chosen = { next: PASSWORD, confirm: PASSWORD };
const show = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);

it("keeps names from adding their own HTML to the invitation email", () => {
  const { html } = buildInviteEmail({ inviter: "<b>Eve</b>", company: "A & <i>B</i>", url: "https://x.test/invite?token=a&b=c", days: 7 });
  expect(html).not.toMatch(/<b>Eve|<i>B/);
  expect(html).toContain("A &amp; &lt;i&gt;B&lt;/i&gt;");
});

it("makes invitation links that don't work as sign-in or reset links", () => {
  expect(new Set([hashLoginToken("t"), hashLoginToken("t", "reset"), hashLoginToken("t", "invite")]).size).toBe(3);
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("a company's team (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const day = 24 * 60 * 60_000;
  let next = 0;
  const newEmail = () => `p${next++}@${tag}.test`;
  const addUser = (role: "ADMIN" | "MANAGER" | "TENANT", companyId: string | null) =>
    prisma.user.create({ data: { name: `Person${next} ${tag}`, email: newEmail(), passwordHash: "x", role, companyId } });

  async function build(letter: string) {
    const company = await prisma.company.create({ data: { name: `Team${letter} ${tag}` } });
    const [owner, manager] = [await addUser("MANAGER", company.id), await addUser("MANAGER", company.id)];
    await prisma.company.update({ where: { id: company.id }, data: { ownerId: owner.id } });
    const place = (name: string) =>
      prisma.property.create({
        data: { name: `${name}${letter} ${tag}`, address: "1 Main", city: "Town", state: "AL", zip: "36104", propertyType: "House", companyId: company.id },
      });
    return { company, owner, manager, one: await place("One"), two: await place("Two") };
  }
  type World = Awaited<ReturnType<typeof build>>;
  let a: World, b: World;
  let admin: { id: string; email: string | null };

  const as = (id: string, role = "MANAGER") => Object.assign(signedIn, { id, role });
  const invite = (w: World, email: string, access: Record<string, string | string[]> = { access: "all" }) =>
    sendInvitation(w.company.id, {}, form({ email, ...access }));
  // The token in the newest email to this address
  const tokenFor = (email: string) => {
    const mail = sendEmail.mock.calls.map(([m]) => m).filter((m) => m.to === email).at(-1);
    return new URL(mail.text.match(/https?:\S+\/invite\S+/)[0]).searchParams.get("token")!;
  };
  const invited = async (w: World, access?: Record<string, string | string[]>) => {
    const email = newEmail();
    as(w.owner.id);
    expect(await invite(w, email, access)).toMatchObject({ ok: true });
    return { email, token: tokenFor(email) };
  };
  const joined = async (w: World, access?: Record<string, string | string[]>) => {
    const { email, token } = await invited(w, access);
    expect(await acceptInvitation({ token, name: "Joe", password: PASSWORD })).toMatchObject({ ok: true });
    return prisma.user.findUniqueOrThrow({ where: { email } });
  };
  const valid = async (id: string) => (await checkSession(id, "MANAGER", { twoStep: false, signedInAt: Date.now() })) !== "ended";
  const actions = async (email: string) =>
    (await prisma.accountEvent.findMany({ where: { userEmail: email }, orderBy: { createdAt: "asc" } })).map((e) => [e.action, e.actorEmail]);
  const state = async (w: World) => ({
    users: await prisma.user.findMany({ where: { companyId: w.company.id }, orderBy: { id: "asc" }, include: { accountState: true, propertyAccess: true, managerLimit: true } }),
    invitations: await prisma.invitation.findMany({ where: { companyId: w.company.id }, orderBy: { id: "asc" } }),
  });
  const setOwner = (w: World, ownerId: string) => {
    as(admin.id, "ADMIN");
    return updateCompany(w.company.id, {}, form({ name: w.company.name, ownerId }));
  };

  beforeAll(async () => {
    a = await build("A");
    b = await build("B");
    admin = await addUser("ADMIN", null);
  });
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    signIn.mockReset().mockResolvedValue(undefined);
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "invite" } } });
  });
  afterAll(async () => {
    await prisma.property.deleteMany({ where: { company: { name: { endsWith: tag } } } });
    await prisma.accountEvent.deleteMany({ where: { userEmail: { endsWith: `${tag}.test` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  it("invites by email, and makes the account only when they join", async () => {
    const { email, token } = await invited(a, { access: "selected", propertyId: [a.one.id, b.one.id] });
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    const row = await prisma.invitation.findFirstOrThrow({ where: { email } });
    expect(row.tokenHash).not.toContain(token);
    // Another company's property is left out
    expect(row.propertyIds).toEqual([a.one.id]);

    // Opening the page, as a mail scanner does, uses nothing up
    const page = () => show(InvitePage({ searchParams: Promise.resolve({ token }) }));
    expect(await page()).toContain(`Join ${a.company.name}`);
    expect(await page()).toContain(email);
    expect(await prisma.user.count({ where: { email } })).toBe(0);

    expect((await joinCompany({}, form({ token, name: " ", ...chosen }))).fieldErrors?.name).toBeTruthy();
    expect(await page()).toContain("Choose a password");
    // A missing, short or mistyped password uses nothing up and isn't sent back
    for (const [more, field] of [[{}, "next"], [{ next: "short", confirm: "short" }, "next"], [{ next: PASSWORD, confirm: "mistyped" }, "confirm"]] as const) {
      const answer = await joinCompany({}, form({ token, name: "Joe New", ...more }));
      expect(Object.keys(answer.fieldErrors!)).toEqual([field]);
      expect(JSON.stringify(answer)).not.toContain(PASSWORD);
    }
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    await expect(joinCompany({}, form({ token, name: "Joe New", ...chosen, companyId: b.company.id, role: "ADMIN" }))).rejects.toThrow("redirect /two-step");
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ name: "Joe New", role: "MANAGER", companyId: a.company.id });
    expect(await getManagerProperties(user.id)).toEqual([a.one.id]);
    expect(await bcrypt.compare(PASSWORD, user.passwordHash)).toBe(true);
    // Signed in, but two-step login still comes first
    expect(await checkSession(user.id, "MANAGER", { twoStep: false, signedInAt: Date.now() })).toBe("pending");
    expect(await actions(email)).toEqual([["INVITED", a.owner.email], ["JOINED", a.owner.email]]);

    // Signed in the way an emailed link does it, for this person
    const [provider, options] = signIn.mock.calls[0];
    expect(provider).toBe("email-link");
    expect(await prisma.loginToken.findUnique({ where: { tokenHash: hashLoginToken(options.token) } })).toMatchObject({ userId: user.id, usedAt: null });

    // Once only
    expect(await joinCompany({}, form({ token, name: "Joe", ...chosen }))).toMatchObject({ error: expect.stringContaining("already used") });
    expect(await page()).toContain("Invitation not valid");
  });

  it("needs a clear choice of properties", async () => {
    as(a.owner.id);
    const email = newEmail();
    expect(await invite(a, email, {})).toMatchObject({ error: expect.stringContaining("Choose which") });
    expect(await invite(a, email, { access: "selected", shown: a.one.id })).toMatchObject({ error: expect.stringContaining("at least one") });
    expect((await invite(a, "nonsense")).fieldErrors?.email).toBeTruthy();
    expect(sendEmail).not.toHaveBeenCalled();
    const all = await joined(a);
    expect(await getManagerProperties(all.id)).toBeNull();
    const none = await joined(a, { access: "selected" });
    expect(await getManagerProperties(none.id)).toEqual([]);
  });

  it("refuses links that are old, replaced, cancelled or made up", async () => {
    const refused = { ok: false, reason: "expired" };
    const accept = (token: unknown) => acceptInvitation({ token, name: "Joe", password: PASSWORD });

    const first = await invited(a);
    const { id } = await prisma.invitation.findFirstOrThrow({ where: { email: first.email } });
    expect(await sendAgain(a.company.id, id, {})).toMatchObject({ ok: true });
    const newest = tokenFor(first.email);
    expect(newest).not.toBe(first.token);
    expect(await accept(first.token)).toEqual(refused);

    await prisma.invitation.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getInvitation(newest)).toBeNull();
    expect(await accept(newest)).toEqual(refused);

    const second = await invited(a);
    const row = await prisma.invitation.findFirstOrThrow({ where: { email: second.email } });
    expect(await cancelInvite(a.company.id, row.id, {})).toEqual({ ok: true });
    expect(await accept(second.token)).toEqual(refused);
    expect(await cancelInvite(a.company.id, row.id, {})).toMatchObject({ error: expect.stringContaining("already accepted or cancelled") });
    expect((await actions(second.email)).at(-1)).toEqual(["INVITE_CANCELLED", a.owner.email]);

    for (const token of ["", "x", null, "a".repeat(43), ["a", "b"]]) expect(await accept(token)).toEqual(refused);
    expect(await prisma.user.count({ where: { email: { in: [first.email, second.email] } } })).toBe(0);
  });

  it("makes one account when the button is pressed twice at once", async () => {
    const { email, token } = await invited(a);
    const results = await Promise.all([1, 2, 3].map(() => acceptInvitation({ token, name: "Joe", password: PASSWORD })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("puts someone invited by two companies in one of them only", async () => {
    const email = newEmail();
    const tokens = [];
    for (const w of [a, b]) {
      as(w.owner.id);
      expect(await invite(w, email)).toMatchObject({ ok: true });
      tokens.push(tokenFor(email));
    }
    const results = await Promise.all(tokens.map((token) => acceptInvitation({ token, name: "Joe", password: PASSWORD })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: "has_account" });
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("doesn't tell an owner that someone has an account elsewhere", async () => {
    as(a.owner.id);
    const unknown = newEmail();
    const known = [b.manager.email!, admin.email!];
    const answer = async (email: string) => JSON.stringify(await invite(a, email)).replace(email, "");
    const expected = await answer(unknown);
    for (const email of known) {
      expect(await answer(email)).toBe(expected);
      const mail = sendEmail.mock.calls.at(-1)![0];
      expect(mail.to).toBe(email);
      expect(mail.text).toContain("already has a PropManager account");
      expect(mail.text).not.toContain("token=");
    }
    expect(await show(TeamPage())).toContain(b.manager.email);
    expect(await prisma.user.findUnique({ where: { id: b.manager.id } })).toMatchObject({ companyId: b.company.id });
    // People of their own company they may know about
    expect((await invite(a, a.manager.email!)).fieldErrors?.email).toEqual([expect.stringContaining("already a manager here")]);
    const tenant = await addUser("TENANT", a.company.id);
    expect((await invite(a, tenant.email!)).fieldErrors?.email).toEqual([expect.stringContaining("tenants")]);
    // An admin sees all accounts, so gets a plain answer
    as(admin.id, "ADMIN");
    expect((await invite(a, b.manager.email!)).fieldErrors?.email).toEqual([expect.stringContaining("already has an account")]);
  });

  it("lets nobody but the company's owner and admins do any of it", async () => {
    const { email } = await invited(a);
    const { id } = await prisma.invitation.findFirstOrThrow({ where: { email } });
    const tenant = await addUser("TENANT", a.company.id);
    const before = await state(a);
    sendEmail.mockClear();
    const no = { error: expect.stringContaining("Only the company's owner or an admin") };
    // Another company's owner, a manager who isn't the owner, and a tenant,
    // also when their session claims to be more than they are
    for (const [who, role] of [[b.owner.id, "MANAGER"], [a.manager.id, "MANAGER"], [tenant.id, "TENANT"], [b.owner.id, "ADMIN"], ["nobody", "MANAGER"]]) {
      as(who, role);
      expect(await invite(a, newEmail())).toMatchObject(no);
      expect(await sendAgain(a.company.id, id, {})).toMatchObject(no);
      expect(await cancelInvite(a.company.id, id, {})).toMatchObject(no);
      expect(await removeTeamManager(a.company.id, a.manager.id, {})).toMatchObject(no);
    }
    // Their own company, but someone or something of the other one
    as(b.owner.id);
    expect(await removeTeamManager(b.company.id, a.manager.id, {})).toMatchObject({ error: "Manager not found." });
    expect(await cancelInvite(b.company.id, id, {})).toMatchObject({ error: expect.stringContaining("already accepted") });
    expect(await sendAgain(b.company.id, id, {})).toMatchObject({ error: expect.stringContaining("already accepted") });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await state(a)).toEqual(before);

    as(a.manager.id);
    await expect(TeamPage()).rejects.toThrow("404");
    await expect(CompanyTeamPage({ params: Promise.resolve({ id: a.company.id }) })).rejects.toThrow("Forbidden");
    as("x", "TWO_STEP_PENDING");
    await expect(invite(a, newEmail())).rejects.toThrow();
    as(b.owner.id);
    expect(await show(TeamPage())).not.toContain(a.manager.email);
  });

  it("removes a manager at once, keeps their work, and lets the owner invite them again", async () => {
    const person = await joined(a);
    await prisma.propertyCreator.create({ data: { propertyId: a.two.id, userId: person.id } });
    await prisma.loginToken.create({ data: { userId: person.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + day) } });
    expect(await valid(person.id)).toBe(true);

    as(a.owner.id);
    expect(await removeTeamManager(a.company.id, person.id, {})).toEqual({ ok: true });
    expect(await valid(person.id)).toBe(false);
    expect(await prisma.loginToken.count({ where: { userId: person.id, usedAt: null } })).toBe(0);
    expect(await getPropertyCreator(a.two.id)).toBe(a.owner.id);
    expect(await prisma.property.count({ where: { id: a.two.id } })).toBe(1);
    expect(await removeTeamManager(a.company.id, person.id, {})).toMatchObject({ error: expect.stringContaining("can't sign in any more") });
    expect(await show(TeamPage())).toContain("Removed");
    expect((await actions(person.email!)).at(-1)).toEqual(["REMOVED", a.owner.email!]);

    // Another company can't take them over
    as(b.owner.id);
    expect(await invite(b, person.email!)).toMatchObject({ ok: true });
    expect(sendEmail.mock.calls.at(-1)![0].text).not.toContain("token=");

    // Back with what the new invitation says, under the same account and name
    as(a.owner.id);
    expect(await invite(a, person.email!, { access: "selected", propertyId: a.one.id })).toMatchObject({ ok: true });
    const token = tokenFor(person.email!);
    expect(await getInvitation(token)).toMatchObject({ returning: true });
    expect(await valid(person.id)).toBe(false);
    expect(await show(InvitePage({ searchParams: Promise.resolve({ token }) }))).not.toContain("Choose a password");
    // The password they had stays, even if the form is changed by hand
    await expect(joinCompany({}, form({ token, next: "something else entirely", confirm: "something else entirely" }))).rejects.toThrow("redirect /two-step");
    expect(await valid(person.id)).toBe(true);
    // The session from before they were removed stays ended
    expect(await checkSession(person.id, "MANAGER", { twoStep: false, signedInAt: Date.now() - 60_000 })).toBe("ended");
    expect(await getManagerProperties(person.id)).toEqual([a.one.id]);
    expect(await prisma.user.findUnique({ where: { id: person.id } })).toMatchObject({ name: "Joe", companyId: a.company.id, passwordHash: person.passwordHash });
  });

  it("lets an admin put a removed manager back, but an owner can't undo an admin's disabling", async () => {
    const person = await joined(a);
    as(a.owner.id);
    expect(await removeTeamManager(a.company.id, person.id, {})).toEqual({ ok: true });
    as(admin.id, "ADMIN");
    expect(await changeAccount(person.id, false, {}, form({}))).toMatchObject({ ok: true });
    expect(await valid(person.id)).toBe(true);
    expect(await prisma.removedManager.count({ where: { userId: person.id } })).toBe(0);

    expect(await changeAccount(person.id, true, {}, form({}))).toMatchObject({ ok: true });
    as(a.owner.id);
    expect((await invite(a, person.email!)).fieldErrors?.email).toEqual([expect.stringContaining("Only an admin can enable it")]);
    expect(await removeTeamManager(a.company.id, person.id, {})).toMatchObject({ error: expect.any(String) });
    expect(await prisma.removedManager.count({ where: { userId: person.id } })).toBe(0);
  });

  it("never removes the owner, or yourself", async () => {
    as(a.owner.id);
    expect(await removeTeamManager(a.company.id, a.owner.id, {})).toMatchObject({ error: expect.stringContaining("yourself") });
    as(admin.id, "ADMIN");
    expect(await removeTeamManager(a.company.id, a.owner.id, {})).toMatchObject({ error: expect.stringContaining("owner can't be removed") });
    expect(await valid(a.owner.id)).toBe(true);
  });

  it("lets admins invite and remove for any company, and keeps it in the history", async () => {
    as(admin.id, "ADMIN");
    const email = newEmail();
    expect(await invite(b, email)).toMatchObject({ ok: true });
    expect(await acceptInvitation({ token: tokenFor(email), name: "Joe", password: PASSWORD })).toMatchObject({ ok: true });
    const { id, companyId } = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(companyId).toBe(b.company.id);
    expect(await show(CompanyTeamPage({ params: Promise.resolve({ id: b.company.id }) }))).toContain(email);
    expect(await removeTeamManager(b.company.id, id, {})).toEqual({ ok: true });
    expect(await actions(email)).toEqual([["INVITED", admin.email], ["JOINED", admin.email], ["REMOVED", admin.email]]);
    // The page shows the last 100 changes, and other tests make some at the same time
    const cancelled = newEmail();
    expect(await invite(b, cancelled)).toMatchObject({ ok: true });
    const { id: invitationId } = await prisma.invitation.findFirstOrThrow({ where: { email: cancelled } });
    expect(await cancelInvite(b.company.id, invitationId, {})).toEqual({ ok: true });
    const html = await show(HistoryPage());
    for (const text of ["cancelled the invitation of", "invited, and now joined", "removed", email]) expect(html).toContain(text);
  });

  it("gives the owner every property, and stops the invitations of the one before", async () => {
    const limited = await joined(b, { access: "selected", propertyId: b.one.id });
    const { token } = await invited(b);
    expect(await setOwner(b, limited.id)).toEqual({ ok: true });
    expect(await getManagerProperties(limited.id)).toBeNull();
    expect(await acceptInvitation({ token, name: "Joe", password: PASSWORD })).toMatchObject({ reason: "expired" });
    // Not even an admin can limit an owner
    expect(await changeProperties(limited.id, {}, form({ access: "selected", shown: [b.one.id, b.two.id], propertyId: b.one.id }))).toMatchObject({
      error: expect.stringContaining("own the company"),
    });
    expect(await getManagerProperties(limited.id)).toBeNull();
    as(b.owner.id);
    expect(await invite(b, newEmail())).toMatchObject({ error: expect.stringContaining("Only the company's owner") });
    expect(await setOwner(b, b.owner.id)).toEqual({ ok: true });
  });

  it("stops an invitation when the person who sent it can't invite any more", async () => {
    const other = await addUser("ADMIN", null);
    as(other.id, "ADMIN");
    const email = newEmail();
    expect(await invite(b, email)).toMatchObject({ ok: true });
    const token = tokenFor(email);
    expect(await getInvitation(token)).toMatchObject({ email });
    await prisma.accountState.create({ data: { userId: other.id, disabledAt: new Date() } });
    expect(await getInvitation(token)).toBeNull();
    expect(await acceptInvitation({ token, name: "Joe", password: PASSWORD })).toMatchObject({ reason: "expired" });
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("invites nobody into a disabled company", async () => {
    const { token } = await invited(b);
    await prisma.disabledCompany.create({ data: { companyId: b.company.id } });
    expect(await getInvitation(token)).toBeNull();
    expect(await acceptInvitation({ token, name: "Joe", password: PASSWORD })).toMatchObject({ reason: "expired" });
    as(admin.id, "ADMIN");
    expect(await invite(b, newEmail())).toMatchObject({ error: expect.stringContaining("disabled") });
    await prisma.disabledCompany.delete({ where: { companyId: b.company.id } });
    expect(await getInvitation(token)).toMatchObject({ company: b.company.name });
  });

  it("offers and accepts only managers of the same company when sharing", async () => {
    const [mine, theirs] = [await joined(a, { access: "selected" }), await joined(b, { access: "selected" })];
    const gone = await joined(a, { access: "selected" });
    as(a.owner.id);
    await removeTeamManager(a.company.id, gone.id, {});
    const offered = async () => (await getShareChoices(a.one)).map((m) => m.email);
    expect(await offered()).toContain(mine.email);
    for (const email of [theirs.email, b.owner.email, gone.email, a.owner.email, admin.email]) expect(await offered()).not.toContain(email);

    // Also when the form is changed by hand
    for (const email of [theirs.email!, gone.email!]) {
      expect((await sharePropertyWithManager(a.one.id, {}, form({ email }))).fieldErrors?.email).toEqual([expect.stringContaining("No active manager in your company")]);
    }
    expect(await getManagerProperties(theirs.id)).toEqual([]);
    expect(await sharePropertyWithManager(a.one.id, {}, form({ email: mine.email! }))).toMatchObject({ ok: true });
    expect(await offered()).not.toContain(mine.email);
  });

  it("shows the company's name to its managers, and Team only to the owner", async () => {
    as(a.owner.id);
    const owner = await show(ManagerLayout({ children: null }));
    expect(owner).toContain(a.company.name);
    expect(owner).toContain("/manager/team");
    as(a.manager.id);
    const manager = await show(ManagerLayout({ children: null }));
    expect(manager).toContain(a.company.name);
    expect(manager).not.toContain("/manager/team");
    expect(manager).not.toContain(b.company.name);
  });

  it("limits how often one person is invited, and forgets an invitation that wasn't sent", async () => {
    as(a.owner.id);
    const failing = newEmail();
    sendEmail.mockRejectedValueOnce(new Error("offline"));
    expect(await invite(a, failing)).toMatchObject({ error: expect.stringContaining("couldn't be sent") });
    expect(await prisma.invitation.count({ where: { email: failing } })).toBe(0);
    expect(await actions(failing)).toEqual([]);

    const email = newEmail();
    for (let i = 0; i < 5; i++) expect(await invite(a, email)).toMatchObject({ ok: true });
    expect(await invite(a, email)).toMatchObject({ error: expect.stringContaining("Too many") });
    // The last one sent still works
    expect(await getInvitation(tokenFor(email))).toMatchObject({ email });
  });

  it("says the site is being updated until the tables are there", async () => {
    const missing = new Prisma.PrismaClientKnownRequestError("missing", { code: "P2021", clientVersion: "x" });
    const spy = vi.spyOn(prisma, "$transaction").mockRejectedValue(missing);
    expect(await inviteManager({ actorId: a.owner.id, companyId: a.company.id, email: newEmail(), selected: null })).toBe("not_ready");
    expect(await removeFromCompany({ actorId: a.owner.id, companyId: a.company.id, userId: a.manager.id })).toBe("not_ready");
    spy.mockRestore();
  });
});
