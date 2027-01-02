import bcrypt from "bcryptjs";
import { getRemoved } from "./accounts";
import { endSessions } from "./change-password";
import { getContactEmail } from "./company-contact";
import { sendEmail } from "./email";
import type { AccountAction } from "./generated/prisma/enums";
import { Prisma } from "./generated/prisma/client";
import { buildHasAccountEmail, buildInviteEmail } from "./invite-email";
import { LOGIN_LINK_TTL_MINUTES, generateLoginToken, hashLoginToken, isWellFormedLoginToken } from "./login-link";
import { isReadOnly } from "./plans";
import { prisma } from "./prisma";
import { describeAccess, tablesMissing } from "./property-access";
import { refundAttempt, takeAttempt, type Limit } from "./rate-limit";

// The managers of a company: inviting them by email, and removing them. Done by
// the company's owner, or by an admin for any company.

export const INVITE_DAYS = 7;
// So nobody can use us to flood a mailbox
const COMPANY_LIMIT: Limit = { name: "invite", max: 30, windowMinutes: 24 * 60, failClosed: true };
export const EMAIL_LIMIT: Limit = { name: "invite-email", max: 5, windowMinutes: 24 * 60, failClosed: true };

type Tx = Prisma.TransactionClient;
type Refusal = "forbidden" | "not_ready";

const personSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  companyId: true,
  accountState: { select: { disabledAt: true } },
} as const;

type Person = Prisma.UserGetPayload<{ select: typeof personSelect }>;

// The one rule for who may do any of this. `companyId` can come from a page, so
// it is only trusted after this.
function mayManage(actor: Person | null, company: { id: string; ownerId: string | null }): actor is Person {
  if (!actor || actor.accountState?.disabledAt) return false;
  return actor.role === "ADMIN" || (actor.role === "MANAGER" && actor.companyId === company.id && company.ownerId === actor.id);
}

async function lockCompany(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${id} FOR UPDATE`;
  return tx.company.findUnique({ where: { id }, include: { disabled: true, owner: { select: personSelect } } });
}

// Changes to one company take turns, also with an admin changing its owner
async function manage<T>(
  actorId: string,
  companyId: string,
  change: (tx: Tx, actor: Person, company: NonNullable<Awaited<ReturnType<typeof lockCompany>>>) => Promise<T>
): Promise<T | Refusal> {
  try {
    return await prisma.$transaction(async (tx) => {
      const company = await lockCompany(tx, companyId);
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: personSelect });
      if (!company || !mayManage(actor, company)) return "forbidden";
      return change(tx, actor, company);
    });
  } catch (error) {
    if (tablesMissing(error)) return "not_ready";
    throw error;
  }
}

const record = (
  tx: Tx,
  action: AccountAction,
  data: { userId?: string; userEmail: string; actorEmail: string; reason: string }
) => tx.accountEvent.create({ data: { action, ...data } });

const propertiesOf = (tx: Tx, companyId: string, ids: string[]) =>
  tx.property.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: "asc" } });

// The page's link always points at the configured site, like sign-in links
export function buildInviteUrl(token: string): string {
  const url = new URL("/invite", process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000");
  url.searchParams.set("token", token);
  return url.toString();
}

export type InviteResult =
  | "ok"
  | Refusal
  | "company_disabled"
  | "read_only"
  | "member"
  | "tenant"
  | "account_disabled"
  | "has_account"
  | "too_many"
  | "not_sent";

// `selected` null means all properties. Inviting the same person again replaces
// the first invitation, so only the newest link works.
export async function inviteManager(input: {
  actorId: string;
  companyId: string;
  email: string;
  selected: string[] | null;
}): Promise<InviteResult> {
  const { actorId, companyId, email, selected } = input;

  const { token, tokenHash } = generateLoginToken("invite");
  const prepared = await manage(actorId, companyId, async (tx, actor, company) => {
    if (company.disabled) return "company_disabled" as const;
    const person = await tx.user.findUnique({ where: { email }, select: { ...personSelect, removedManager: true } });
    const isOurs = person?.companyId === companyId;
    if (person && isOurs) {
      if (person.role !== "MANAGER") return "tenant" as const;
      if (!person.accountState?.disabledAt) return "member" as const;
      // Disabled by an admin or for not being used: only an admin decides that
      if (!person.removedManager) return "account_disabled" as const;
    }
    // Admins see every account anyway. An owner gets the same answer as always.
    const elsewhere = !!person && !isOurs;
    if (elsewhere && actor.role === "ADMIN") return "has_account" as const;

    const names = selected && (await propertiesOf(tx, companyId, selected));
    return { actor, company, elsewhere, properties: names };
  });
  if (typeof prepared === "string") return prepared;
  if (await isReadOnly(companyId)) return "read_only";

  const { actor, company, elsewhere, properties } = prepared;
  // Per person across companies, so many owners can't flood one mailbox either
  if (!(await takeAttempt(EMAIL_LIMIT, email)) || !(await takeAttempt(COMPANY_LIMIT, companyId))) return "too_many";

  const data = {
    tokenHash,
    invitedById: actorId,
    allProperties: !properties,
    propertyIds: properties?.map((p) => p.id) ?? [],
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000),
  };
  // Checked again, as their rights could have ended in the meantime
  const saved = await manage(actorId, companyId, async (tx) => {
    await tx.invitation.upsert({
      where: { companyId_email: { companyId, email } },
      create: { companyId, email, ...data },
      update: data,
    });
    const event = await record(tx, "INVITED", { userEmail: email, actorEmail: actor.email!, reason: `${company.name}: ${describeAccess(properties && properties.map((p) => p.name))}` });
    return { eventId: event.id };
  });
  if (typeof saved === "string") return saved;

  const about = { inviter: actor.name, company: company.name };
  const url = buildInviteUrl(token);
  const message = elsewhere ? buildHasAccountEmail(about) : buildInviteEmail({ ...about, url, days: INVITE_DAYS });
  const live = process.env.NODE_ENV === "production";
  // Lets you test locally without a mail account
  if (process.env.NODE_ENV === "development" && !elsewhere) console.log(`[dev] invitation for ${email}: ${url}`);
  try {
    const { sent } = await sendEmail({ to: email, ...message });
    if (!sent && live) throw new Error("Email isn't set up");
    return "ok";
  } catch (error) {
    console.error("Invitation email failed", error);
    await prisma.invitation.deleteMany({ where: { tokenHash } });
    await prisma.accountEvent.deleteMany({ where: { id: saved.eventId } });
    await refundAttempt(EMAIL_LIMIT, email);
    await refundAttempt(COMPANY_LIMIT, companyId);
    return "not_sent";
  }
}

export async function resendInvitation(actorId: string, companyId: string, id: string): Promise<InviteResult | "gone"> {
  const found = await manage(actorId, companyId, async (tx) => tx.invitation.findFirst({ where: { id, companyId } }));
  if (typeof found === "string") return found;
  if (!found) return "gone";
  return inviteManager({ actorId, companyId, email: found.email, selected: found.allProperties ? null : found.propertyIds });
}

export async function cancelInvitation(actorId: string, companyId: string, id: string): Promise<"ok" | Refusal | "gone"> {
  return manage(actorId, companyId, async (tx, actor, company) => {
    const found = await tx.invitation.findFirst({ where: { id, companyId } });
    if (!found) return "gone" as const;
    await tx.invitation.delete({ where: { id } });
    await record(tx, "INVITE_CANCELLED", { userEmail: found.email, actorEmail: actor.email!, reason: company.name });
    return "ok" as const;
  });
}

export type RemoveManagerResult = "ok" | Refusal | "not_found" | "self" | "owner" | "already";

// Shuts a manager out of the company at once. The account and everything they
// added stay. The owner can invite them again, an admin can enable the account.
export async function removeFromCompany(input: { actorId: string; companyId: string; userId: string }): Promise<RemoveManagerResult> {
  const { actorId, companyId, userId } = input;
  return manage(actorId, companyId, async (tx, actor, company) => {
    if (userId === actorId) return "self" as const;
    // Takes turns with a change to their properties
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const person = await tx.user.findUnique({ where: { id: userId }, select: personSelect });
    if (person?.role !== "MANAGER" || person.companyId !== companyId) return "not_found" as const;
    if (company.ownerId === userId) return "owner" as const;
    if (person.accountState?.disabledAt) return "already" as const;

    const now = new Date();
    await tx.accountState.upsert({ where: { userId }, create: { userId, disabledAt: now }, update: { disabledAt: now } });
    await tx.removedManager.upsert({ where: { userId }, create: { userId, removedAt: now }, update: { removedAt: now } });
    // Also so an old session doesn't come back to life if they return
    await endSessions(tx, userId, null);

    // Someone has to be able to manage who shares the properties they created
    const { owner } = company;
    if (owner?.role === "MANAGER") {
      await tx.propertyCreator.updateMany({ where: { userId }, data: { userId: owner.id } });
    }
    await record(tx, "REMOVED", { userId, userEmail: person.email!, actorEmail: actor.email!, reason: company.name });
    return "ok" as const;
  });
}

const findInvitation = (tx: Tx, token: string) =>
  tx.invitation.findUnique({
    where: { tokenHash: hashLoginToken(token, "invite") },
    include: { company: { include: { disabled: true } }, invitedBy: { select: personSelect } },
  });

type Found = NonNullable<Awaited<ReturnType<typeof findInvitation>>>;

const isOpen = (i: Found | null, now = new Date()): i is Found =>
  !!i && i.expiresAt > now && !i.company.disabled && mayManage(i.invitedBy, i.company);

// For the page. Only looks; the invitation is used when they press the button.
export async function getInvitation(token: unknown) {
  if (!isWellFormedLoginToken(token)) return null;
  try {
    const found = await findInvitation(prisma, token);
    if (!isOpen(found)) return null;
    const person = await prisma.user.findUnique({ where: { email: found.email }, select: { companyId: true, removedManager: true } });
    const returning = !!person?.removedManager && person.companyId === found.companyId;
    return { email: found.email, company: found.company.name, returning };
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

export type AcceptResult = { ok: true; loginToken: string } | { ok: false; reason: "expired" | "has_account" };

class Refused extends Error {
  constructor(public reason: "expired" | "has_account") {
    super(reason);
  }
}

// Makes the account, or opens it again for someone who was removed, and gives a
// sign-in link's token, so they continue the same way as with an emailed link:
// two-step login still comes after it. The caller has checked the password.
// Someone who returns keeps the one they had, so theirs is null.
export async function acceptInvitation(input: { token: unknown; name: string; password: string | null }): Promise<AcceptResult> {
  const { token, name, password } = input;
  const expired: AcceptResult = { ok: false, reason: "expired" };
  if (!isWellFormedLoginToken(token)) return expired;
  const seen = await findInvitation(prisma, token);
  if (!isOpen(seen)) return expired;

  const passwordHash = password === null ? null : await bcrypt.hash(password, 12);
  const chosenAt = new Date();
  const login = generateLoginToken();
  try {
    await prisma.$transaction(async (tx) => {
      await lockCompany(tx, seen.companyId);
      // Read again now that nothing can change, then used up
      const invitation = await findInvitation(tx, token);
      if (!isOpen(invitation)) throw new Refused("expired");
      const { count } = await tx.invitation.deleteMany({ where: { id: invitation.id, tokenHash: invitation.tokenHash } });
      if (count !== 1) throw new Refused("expired");

      const { email, companyId, company } = invitation;
      const properties = invitation.allProperties ? null : await propertiesOf(tx, companyId, invitation.propertyIds);
      const person = await tx.user.findUnique({ where: { email }, select: { ...personSelect, removedManager: true } });
      let userId: string;
      if (person) {
        const mayReturn = person.companyId === companyId && person.role === "MANAGER" && person.removedManager;
        if (!mayReturn) throw new Refused("has_account");
        userId = person.id;
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        await tx.removedManager.delete({ where: { userId } });
        await tx.accountState.update({ where: { userId }, data: { disabledAt: null, lastActiveAt: new Date() } });
        await tx.inactivityWarning.deleteMany({ where: { userId } });
        // What the invitation says, not what they had
        await tx.managerLimit.deleteMany({ where: { userId } });
        await tx.propertyAccess.deleteMany({ where: { userId } });
      } else {
        // They were returning a moment ago, but their account is gone now
        if (!passwordHash) throw new Refused("expired");
        // The migration that finds older accounts without a password goes by passwordChange
        const passwordChange = { create: { changedAt: chosenAt, keptSignIn: new Date(-1) } };
        userId = (await tx.user.create({ data: { name, email, passwordHash, role: "MANAGER", companyId, passwordChange } })).id;
      }
      if (properties) {
        await tx.managerLimit.create({ data: { userId } });
        await tx.propertyAccess.createMany({ data: properties.map((p) => ({ userId, propertyId: p.id })) });
      }
      await tx.loginToken.create({
        data: { userId, tokenHash: login.tokenHash, expiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MINUTES * 60_000) },
      });
      const access = describeAccess(properties && properties.map((p) => p.name));
      await record(tx, "JOINED", { userId, userEmail: email, actorEmail: invitation.invitedBy.email!, reason: `${company.name}: ${access}` });
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    // The same person accepting two companies' invitations at the same moment
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "has_account" };
    throw error;
  }
  return { ok: true, loginToken: login.token };
}

// `email` null removes it. Works in a read-only company too: tenants still need
// to know where to write.
export async function setContactEmail(actorId: string, companyId: string, email: string | null): Promise<"ok" | Refusal> {
  return manage(actorId, companyId, async (tx, actor, company) => {
    const before = (await tx.companyContact.findUnique({ where: { companyId } }))?.email ?? null;
    if (email === before) return "ok" as const;
    if (email) await tx.companyContact.upsert({ where: { companyId }, create: { companyId, email }, update: { email } });
    else await tx.companyContact.delete({ where: { companyId } });
    await tx.companyEvent.create({
      data: {
        action: "CONTACT_CHANGED",
        companyId,
        companyName: company.name,
        actorEmail: actor.email!,
        detail: email ? (before ? `${email}, was ${before}` : email) : `Removed. Was ${before}`,
      },
    });
    return "ok" as const;
  });
}

// Everything the Team page shows, or null if this person may not see it
export async function getTeam(actorId: string, companyId: string) {
  const [actor, company] = await Promise.all([
    prisma.user.findUnique({ where: { id: actorId }, select: personSelect }),
    prisma.company.findUnique({ where: { id: companyId }, include: { properties: { select: { id: true, name: true }, orderBy: { name: "asc" } } } }),
  ]);
  if (!company || !mayManage(actor, company)) return null;

  const managers = await prisma.user.findMany({
    where: { role: "MANAGER", companyId },
    select: { ...personSelect, managerLimit: true, propertyAccess: { select: { property: { select: { name: true } } } } },
    orderBy: { name: "asc" },
  });
  const removed = await getRemoved(managers.map((m) => m.id));
  const invitations = await prisma.invitation
    .findMany({ where: { companyId }, include: { invitedBy: { select: { email: true } } }, orderBy: { createdAt: "desc" } })
    .catch((error) => {
      if (tablesMissing(error)) return [];
      throw error;
    });
  const nameOf = new Map(company.properties.map((p) => [p.id, p.name]));

  return {
    company: { id: company.id, name: company.name },
    contactEmail: await getContactEmail(company.id),
    properties: company.properties,
    managers: managers.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      isYou: m.id === actorId,
      isOwner: m.id === company.ownerId,
      status: removed.has(m.id) ? ("REMOVED" as const) : m.accountState?.disabledAt ? ("DISABLED" as const) : ("ACTIVE" as const),
      access: describeAccess(m.managerLimit && m.propertyAccess.map((a) => a.property.name).sort()),
    })),
    invitations: invitations.map((i) => ({
      id: i.id,
      email: i.email,
      invitedBy: i.invitedBy.email,
      expiresAt: i.expiresAt,
      expired: i.expiresAt <= new Date(),
      access: describeAccess(i.allProperties ? null : i.propertyIds.flatMap((id) => nameOf.get(id) ?? [])),
    })),
  };
}
