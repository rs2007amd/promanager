import bcrypt from "bcryptjs";
import { endSessions } from "./change-password";
import { sendEmail } from "./email";
import { Prisma } from "./generated/prisma/client";
import type { AccountAction } from "./generated/prisma/enums";
import { buildTenantHasAccountEmail, buildTenantInviteEmail } from "./invite-email";
import { LOGIN_LINK_TTL_MINUTES, generateLoginToken, hashLoginToken, isWellFormedLoginToken } from "./login-link";
import { prisma } from "./prisma";
import { tablesMissing, type ManagerFilters } from "./property-access";
import { refundAttempt, takeAttempt, type Limit } from "./rate-limit";
import { EMAIL_LIMIT, INVITE_DAYS } from "./team";
import { contactSelect, getContact, stillCounts } from "./tenant-contact";

// Inviting tenants by email to set up their own account. The tenant is there
// from the start, so they can have a lease and charges before they accept.

// Higher than for managers, as a company may start with a whole building
const COMPANY_LIMIT: Limit = { name: "invite-tenant", max: 100, windowMinutes: 24 * 60, failClosed: true };

type Tx = Prisma.TransactionClient;

// Also in the minutes before the migration has run, when an account still
// needs an address
const notReady = (error: unknown) =>
  tablesMissing(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2011");

export function buildJoinUrl(token: string): string {
  const url = new URL("/join", process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000");
  url.searchParams.set("token", token);
  return url.toString();
}

// Changes to one tenant take turns
async function lockTenant(tx: Tx, where: Prisma.TenantWhereInput, id: string) {
  await tx.$queryRaw`SELECT u."id" FROM "User" u JOIN "Tenant" t ON t."userId" = u."id" WHERE t."id" = ${id} FOR UPDATE OF u`;
  return tx.tenant.findFirst({ where: { AND: [where, { id }] }, select: { ...contactSelect, userId: true, invitation: true } });
}

const record = (tx: Tx, action: AccountAction, userId: string, userEmail: string, actorEmail: string, company: string) =>
  tx.accountEvent.create({ data: { action, userId, userEmail, actorEmail, reason: `${company}, as a tenant` } });

const actorOf = (tx: Tx, mine: ManagerFilters) =>
  tx.user.findUniqueOrThrow({ where: { id: mine.userId }, select: { name: true, email: true, company: { select: { name: true } } } });

// Adds a tenant who gets no login, for someone without an email address
export async function addWithoutInviting(mine: ManagerFilters, person: { name: string; phone: string | null }): Promise<{ ok: true; tenantId: string } | { ok: false; reason: "not_ready" }> {
  try {
    return { ok: true, tenantId: (await createTenantRow(prisma, mine, person)).id };
  } catch (error) {
    if (notReady(error)) return { ok: false, reason: "not_ready" };
    throw error;
  }
}

const createTenantRow = (tx: Tx, mine: ManagerFilters, { name, phone }: { name: string; phone: string | null }) =>
  tx.tenant.create({
    data: {
      phone,
      addition: { create: { managerId: mine.userId } },
      user: { create: { name, email: null, passwordHash: "", role: "TENANT", companyId: mine.companyId } },
    },
    select: { id: true, userId: true },
  });

export type SendResult =
  | { ok: true; tenantId: string; email: string }
  // `tenant` is one this manager can see, who has this address already
  | { ok: false; reason: "yours"; tenant: string }
  | { ok: false; reason: "not_ready" | "not_found" | "joined" | "no_email" | "too_many" | "not_sent" };

class Refused extends Error {
  constructor(public reason: "not_found" | "joined") {
    super(reason);
  }
}

// Invites a new tenant, or one who is there already: again, at another address,
// or for the first time. Only the newest link works. The answer never says
// whether the address has an account, unless it is a tenant they can see.
export async function inviteTenant(
  mine: ManagerFilters,
  who: { tenantId: string; email?: string } | { email: string; name: string; phone: string | null }
): Promise<SendResult> {
  const existingId = "tenantId" in who ? who.tenantId : null;
  try {
    let email = who.email;
    if (existingId) {
      const tenant = await prisma.tenant.findFirst({ where: { AND: [mine.editableTenant, { id: existingId }] }, select: { user: { select: { email: true } }, invitation: true } });
      if (!tenant) return { ok: false, reason: "not_found" };
      // Someone with an account is only invited at its own address
      email = tenant.user.email ?? email ?? tenant.invitation?.email;
    }
    if (!email) return { ok: false, reason: "no_email" };

    const clash = await prisma.tenant.findFirst({
      where: {
        AND: [mine.tenant, { OR: [{ user: { email } }, { user: { email: null }, invitation: { email, cancelledAt: null } }] }, ...(existingId ? [{ NOT: { id: existingId } }] : [])],
      },
      select: { id: true },
    });
    if (clash) return { ok: false, reason: "yours", tenant: (await getContact(clash.id)).name };

    if (!(await takeAttempt(EMAIL_LIMIT, email)) || !(await takeAttempt(COMPANY_LIMIT, mine.companyId))) return { ok: false, reason: "too_many" };
    return await save(mine, existingId, email, "tenantId" in who ? null : who);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    if (notReady(error)) return { ok: false, reason: "not_ready" };
    throw error;
  }
}

async function save(mine: ManagerFilters, existingId: string | null, email: string, person: { name: string; phone: string | null } | null): Promise<SendResult> {
  const { token, tokenHash } = generateLoginToken("join");
  const saved = await prisma.$transaction(async (tx) => {
    const actor = await actorOf(tx, mine);
    const company = actor.company!.name;
    const before = existingId ? await lockTenant(tx, mine.editableTenant, existingId) : null;
    if (existingId && !before) throw new Refused("not_found");
    if (before?.user.accountState?.lastActiveAt || before?.user.accountState?.disabledAt) throw new Refused("joined");
    // Joined, or given this address, a moment ago
    if (before && before.user.email !== null && before.user.email !== email) throw new Refused("joined");

    const { id: tenantId, userId } = before ?? (await createTenantRow(tx, mine, person!));
    const data = { email, tokenHash, invitedBy: actor.email!, createdAt: new Date(), expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000), cancelledAt: null };
    await tx.tenantInvitation.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });

    const last = before?.invitation;
    const again = !!last && !last.cancelledAt && last.email === email;
    const event = await record(tx, again ? "INVITE_RESENT" : "INVITED", userId, email, actor.email!, company);
    const holder = await tx.user.findUnique({ where: { email }, select: { id: true } });
    return { tenantId, userId, last, eventId: event.id, elsewhere: !!holder && holder.id !== userId, inviter: actor.name, company };
  });

  const { tenantId, inviter, company, elsewhere } = saved;
  const url = buildJoinUrl(token);
  const message = elsewhere ? buildTenantHasAccountEmail({ inviter, company }) : buildTenantInviteEmail({ inviter, company, url, days: INVITE_DAYS });
  // Lets you test locally without a mail account
  if (process.env.NODE_ENV === "development" && !elsewhere) console.log(`[dev] tenant invitation for ${email}: ${url}`);
  try {
    const { sent } = await sendEmail({ to: email, ...message });
    if (!sent && process.env.NODE_ENV === "production") throw new Error("Email isn't set up");
    return { ok: true, tenantId, email };
  } catch (error) {
    console.error("Tenant invitation email failed", error);
    await undo(saved, tokenHash, !existingId);
    await refundAttempt(EMAIL_LIMIT, email);
    await refundAttempt(COMPANY_LIMIT, mine.companyId);
    return { ok: false, reason: "not_sent" };
  }
}

// Back to how it was before, so that an earlier link goes on working. Nothing
// if someone invited them again in the meantime.
async function undo(saved: { tenantId: string; userId: string; eventId: string; last: Prisma.TenantInvitationUncheckedCreateInput | null | undefined }, tokenHash: string, isNew: boolean) {
  const { tenantId, last } = saved;
  await prisma.$transaction(async (tx) => {
    await tx.accountEvent.deleteMany({ where: { id: saved.eventId } });
    if (last) await tx.tenantInvitation.updateMany({ where: { tenantId, tokenHash }, data: last });
    else if (!isNew) await tx.tenantInvitation.deleteMany({ where: { tenantId, tokenHash } });
    // Unless another manager gave them a lease just now
    else await tx.user.deleteMany({ where: { id: saved.userId, email: null, tenant: { leases: { none: {} }, invitation: { tokenHash } } } });
  });
}

export async function cancelTenantInvitation(mine: ManagerFilters, tenantId: string): Promise<"ok" | "gone" | "not_ready"> {
  try {
    return await prisma.$transaction(async (tx) => {
      const tenant = await lockTenant(tx, mine.editableTenant, tenantId);
      const invitation = tenant?.invitation;
      if (!invitation || invitation.cancelledAt || !stillCounts(tenant.user, invitation)) return "gone";
      // Kept, as the address can be all we know of them
      await tx.tenantInvitation.update({ where: { tenantId }, data: { cancelledAt: new Date() } });
      const actor = await actorOf(tx, mine);
      await record(tx, "INVITE_CANCELLED", tenant.userId, invitation.email, actor.email!, actor.company!.name);
      return "ok";
    });
  } catch (error) {
    if (notReady(error)) return "not_ready";
    throw error;
  }
}

/* ---------- For the tenant ---------- */

const findInvitation = (tx: Tx, token: string) =>
  tx.tenantInvitation.findUnique({
    where: { tokenHash: hashLoginToken(token, "join") },
    include: { tenant: { select: { ...contactSelect, phone: true, userId: true, user: { select: { ...contactSelect.user.select, company: { select: { name: true, disabled: true } } } } } } },
  });

type Found = NonNullable<Awaited<ReturnType<typeof findInvitation>>>;

function isOpen(i: Found | null): i is Found {
  if (!i || i.cancelledAt || i.expiresAt <= new Date()) return false;
  const { user } = i.tenant;
  return !!user.company && !user.company.disabled && !user.accountState?.disabledAt && stillCounts(user, i);
}

// For the page. Only looks; the invitation is used when they press the button.
export async function getTenantInvitation(token: unknown) {
  if (!isWellFormedLoginToken(token)) return null;
  try {
    const found = await findInvitation(prisma, token);
    if (!isOpen(found)) return null;
    const { user, phone } = found.tenant;
    return { email: found.email, company: user.company!.name, name: user.name, phone: phone ?? "" };
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

export type JoinResult = { ok: true; loginToken: string } | { ok: false; reason: "expired" | "has_account" };

// Sets up the account and gives a sign-in link's token, so they continue the
// same way as with an emailed link. Replaces a temporary password, if they had
// one. The caller has checked what they typed.
export async function acceptTenantInvitation(input: { token: unknown; name: string; phone: string | null; password: string }): Promise<JoinResult> {
  const { token, name, phone, password } = input;
  if (!isWellFormedLoginToken(token) || !(await getTenantInvitation(token))) return { ok: false, reason: "expired" };

  const passwordHash = await bcrypt.hash(password, 12);
  const login = generateLoginToken();
  try {
    const joined = await prisma.$transaction(async (tx) => {
      const seen = await findInvitation(tx, token);
      if (!seen) return false;
      await lockTenant(tx, {}, seen.tenantId);
      // Read again now that nothing can change, then used up
      const invitation = await findInvitation(tx, token);
      if (!isOpen(invitation)) return false;
      const { tenantId, email, tenant } = invitation;
      const { userId } = tenant;
      await tx.tenantInvitation.delete({ where: { tenantId } });

      await tx.user.update({ where: { id: userId }, data: { name, email, passwordHash } });
      await tx.tenant.update({ where: { id: tenantId }, data: { phone } });
      await endSessions(tx, userId, null);
      const lastActiveAt = new Date();
      await tx.accountState.upsert({ where: { userId }, create: { userId, lastActiveAt }, update: { lastActiveAt } });
      await tx.inactivityWarning.deleteMany({ where: { userId } });
      await tx.loginToken.create({ data: { userId, tokenHash: login.tokenHash, expiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MINUTES * 60_000) } });
      await record(tx, "JOINED", userId, email, invitation.invitedBy, tenant.user.company!.name);
      return true;
    });
    return joined ? { ok: true, loginToken: login.token } : { ok: false, reason: "expired" };
  } catch (error) {
    // The address got an account some other way since
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "has_account" };
    throw error;
  }
}

/* ---------- History ---------- */

const verbs: Partial<Record<AccountAction, string>> = {
  INVITED: "invited",
  INVITE_RESENT: "sent the invitation again to",
  INVITE_CANCELLED: "cancelled the invitation of",
};

// For the tenant's page. Managers are shown by name.
export async function getInviteHistory(tenantId: string) {
  const events = await prisma.accountEvent.findMany({
    // Not by action: in the minutes before the migration one of them doesn't exist
    where: { user: { tenant: { id: tenantId } } },
    orderBy: { createdAt: "desc" },
  });
  const managers = await prisma.user.findMany({ where: { role: "MANAGER", email: { in: events.map((e) => e.actorEmail) } }, select: { name: true, email: true } });
  const nameOf = new Map(managers.map((m) => [m.email, m.name]));
  return events.flatMap((e) => {
    const shown = { key: e.id, at: e.createdAt };
    if (e.action === "JOINED") return [{ ...shown, who: e.userEmail, what: "accepted the invitation and joined" }];
    const verb = verbs[e.action];
    return verb ? [{ ...shown, who: nameOf.get(e.actorEmail) ?? "A manager", what: `${verb} ${e.userEmail}` }] : [];
  });
}

// The accounts whose invitation went to an address like this, for an admin's search
export async function findInvitedUsers(text: string): Promise<string[]> {
  try {
    const rows = await prisma.tenantInvitation.findMany({
      where: { email: { contains: text, mode: "insensitive" }, tenant: { user: { email: null } } },
      select: { tenant: { select: { userId: true } } },
    });
    return rows.map((r) => r.tenant.userId);
  } catch (error) {
    if (tablesMissing(error)) return [];
    throw error;
  }
}
