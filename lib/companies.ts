import type { CompanyAction } from "./generated/prisma/enums";
import { Prisma } from "./generated/prisma/client";
import { generateRent } from "./generate-rent";
import { trySyncBilling } from "./billing";
import { startTrial } from "./plans";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// Companies are added, changed, disabled and enabled by admins only. Each
// change is recorded with who did it.

export type CompanyResult = "ok" | "not_found" | "not_admin" | "taken" | "bad_owner" | "unchanged" | "not_ready";

type Tx = Prisma.TransactionClient;

// Runs a change for an admin, and undoes all of it if any part fails
async function asAdmin(actorId: string, change: (tx: Tx, actorEmail: string) => Promise<CompanyResult>): Promise<CompanyResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { email: true, role: true, accountState: { select: { disabledAt: true } } },
      });
      if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";
      return change(tx, actor.email!);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "taken";
    if (tablesMissing(error)) return "not_ready";
    throw error;
  }
}

const nameTaken = async (tx: Tx, name: string, exceptId = "") =>
  (await tx.company.count({ where: { name: { equals: name, mode: "insensitive" }, NOT: { id: exceptId } } })) > 0;

// Changes to one company take turns
async function lockCompany(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${id} FOR UPDATE`;
  return tx.company.findUnique({ where: { id }, include: { owner: { select: { email: true } }, disabled: true } });
}

const record = (tx: Tx, company: { id: string; name: string }, action: CompanyAction, actorEmail: string, detail?: string | null) =>
  tx.companyEvent.create({
    data: { action, companyId: company.id, companyName: company.name, actorEmail, detail: detail || null },
  });

// New companies can't take rent online: it would go to the site's one Stripe account
export function addCompany(actorId: string, name: string): Promise<CompanyResult> {
  return asAdmin(actorId, async (tx, actorEmail) => {
    if (await nameTaken(tx, name)) return "taken";
    const company = await tx.company.create({ data: { name } });
    await record(tx, company, "CREATED", actorEmail);
    await startTrial(tx, company.id, actorEmail);
    return "ok";
  });
}

// Who can be recorded as a company's owner: its own managers, and admins
const canOwn = (companyId: string) =>
  ({
    OR: [{ role: "ADMIN" }, { role: "MANAGER", companyId }],
    NOT: { accountState: { disabledAt: { not: null } } },
  }) satisfies Prisma.UserWhereInput;

// A manager who owns the company always has all of its properties
async function giveAllProperties(tx: Tx, userId: string, actorEmail: string, companyName: string) {
  // Takes turns with a change to their properties
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const { count } = await tx.managerLimit.deleteMany({ where: { userId } });
  await tx.propertyAccess.deleteMany({ where: { userId } });
  if (count === 0) return;
  const { email } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  await tx.accountEvent.create({
    data: { action: "ACCESS_CHANGED", userId, userEmail: email!, actorEmail, reason: `All properties, as the owner of ${companyName}` },
  });
}

export async function changeCompany(input: {
  actorId: string;
  id: string;
  name: string;
  ownerId: string | null;
}): Promise<CompanyResult> {
  const { actorId, id, name, ownerId } = input;
  const result = await asAdmin(actorId, async (tx, actorEmail) => {
    const before = await lockCompany(tx, id);
    if (!before) return "not_found";
    if (await nameTaken(tx, name, id)) return "taken";

    // An owner who was disabled since may stay
    const newOwner = ownerId !== before.ownerId;
    const owner =
      ownerId && newOwner
        ? await tx.user.findFirst({ where: { AND: [canOwn(id), { id: ownerId }] }, select: { email: true } })
        : null;
    if (ownerId && newOwner && !owner) return "bad_owner";

    const company = await tx.company.update({ where: { id }, data: { name, ownerId } });
    if (newOwner && before.ownerId) await tx.invitation.deleteMany({ where: { companyId: id, invitedById: before.ownerId } });
    if (newOwner && ownerId) await giveAllProperties(tx, ownerId, actorEmail, name);
    if (name !== before.name) await record(tx, company, "RENAMED", actorEmail, `Was ${before.name}`);
    if (newOwner) {
      const was = before.owner?.email ?? "not recorded";
      await record(tx, company, "OWNER_CHANGED", actorEmail, `${owner?.email ?? "Not recorded"} (was ${was})`);
    }
    return "ok";
  });
  // Invoices go to the new owner
  if (result === "ok") await trySyncBilling(id);
  return result;
}

export async function setCompanyDisabled(input: {
  actorId: string;
  id: string;
  disabled: boolean;
  reason?: string | null;
}): Promise<CompanyResult> {
  const { actorId, id, disabled, reason } = input;
  const result = await asAdmin(actorId, async (tx, actorEmail) => {
    const company = await lockCompany(tx, id);
    if (!company) return "not_found";
    if (!!company.disabled === disabled) return "unchanged";

    if (disabled) {
      await tx.disabledCompany.create({ data: { companyId: id } });
      // Sign-in links already in managers' inboxes stop working too
      await tx.loginToken.deleteMany({ where: { user: { companyId: id, role: "MANAGER" } } });
    } else {
      await tx.disabledCompany.delete({ where: { companyId: id } });
      // They couldn't sign in, so an old "you haven't used your account"
      // warning doesn't count. If needed they get a new one, with time to react.
      await tx.inactivityWarning.deleteMany({ where: { user: { companyId: id } } });
    }
    await record(tx, company, disabled ? "DISABLED" : "ENABLED", actorEmail, reason);
    return "ok";
  });

  // This month's rent, if it was skipped. Charges that exist aren't added again.
  if (result === "ok" && !disabled) await generateRent(new Date(), { id });
  // Nobody pays for a company whose managers can't sign in
  if (result === "ok") await trySyncBilling(id);
  return result;
}

// The newest events, or none before the migration that adds the table has run
export async function getCompanyEvents(where: Prisma.CompanyEventWhereInput = {}, take?: number) {
  try {
    return await prisma.companyEvent.findMany({ where, take, orderBy: { createdAt: "desc" } });
  } catch (error) {
    if (tablesMissing(error)) return [];
    throw error;
  }
}
