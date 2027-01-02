import bcrypt from "bcryptjs";
import { Prisma } from "./generated/prisma/client";
import { endSessions } from "./change-password";
import { generateTempPassword } from "./passwords";
import { prisma } from "./prisma";
import { describeAccess, tablesMissing } from "./property-access";
import { needsTwoStep, type Role } from "./roles";

// Turning accounts off and on, and remembering when each was last used.

const TOUCH_EVERY_MS = 60 * 60_000;

type Account = {
  role: Role;
  disabledAt: Date | null;
  lastActiveAt: Date | null;
  passwordChange: { changedAt: Date; keptSignIn: Date } | null;
  twoStepSince: Date | null;
};

const accountSelect = {
  role: true,
  accountState: { select: { disabledAt: true, lastActiveAt: true } },
  passwordChange: { select: { changedAt: true, keptSignIn: true } },
  twoStep: { select: { createdAt: true } },
} satisfies Prisma.UserSelect;

export async function getAccount(userId: string): Promise<Account | null> {
  const where = { id: userId };
  const user = await prisma.user
    .findUnique({
      where,
      select: { ...accountSelect, company: { select: { disabled: true } } },
    })
    .catch(async (error) => {
      // The app can go live a few minutes before the migration that adds the
      // DisabledCompany table. No company is disabled yet, so carry on without
      // it. Everything about the account itself is still checked.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2021") throw error;
      const found = await prisma.user.findUnique({ where, select: accountSelect });
      return found && { ...found, company: null };
    });
  if (!user) return null;
  return {
    role: user.role,
    // Managers of a disabled company are shut out too; its tenants can still look
    disabledAt: user.accountState?.disabledAt ?? (user.role === "MANAGER" ? user.company?.disabled?.disabledAt : null) ?? null,
    lastActiveAt: user.accountState?.lastActiveAt ?? null,
    passwordChange: user.passwordChange,
    twoStepSince: user.twoStep?.createdAt ?? null,
  };
}

export async function isDisabled(userId: string): Promise<boolean> {
  return !!(await getAccount(userId))?.disabledAt;
}

// "pending" means the second step of signing in is still to be done
export type SessionCheck = "ended" | "pending" | "signed_in";

// Runs for every signed-in request. The session has ended if the account (or a
// manager's company) was disabled, the account was deleted, its role changed,
// or its password was changed or two-step login reset in another session.
// `twoStep` says whether this session did the second step.
export async function checkSession(
  userId: string,
  role: unknown,
  { twoStep, signedInAt, now = new Date() }: { twoStep: boolean; signedInAt: number; now?: Date }
): Promise<SessionCheck> {
  const account = await getAccount(userId);
  if (!account || account.disabledAt || account.role !== role) return "ended";
  const change = account.passwordChange;
  if (change && signedInAt <= change.changedAt.getTime() && signedInAt !== change.keptSignIn.getTime()) return "ended";
  // Tenants who turned it on need it from then on. The session they did that in
  // is older, and stays; turning it on ended their other ones.
  const since = account.twoStepSince;
  if (!twoStep && (needsTwoStep(role) || (since && signedInAt >= since.getTime()))) return "pending";
  // Only here, because half a sign-in is not using the account
  await noteActivity(userId, account, now);
  return "signed_in";
}

// People stay signed in for weeks, so this follows visits, not sign-ins.
// Written at most once an hour; a failure must not end the session.
async function noteActivity(userId: string, account: Account, now: Date): Promise<void> {
  if (account.lastActiveAt && now.getTime() - account.lastActiveAt.getTime() < TOUCH_EVERY_MS) return;
  try {
    await prisma.accountState.upsert({
      where: { userId },
      create: { userId, lastActiveAt: now },
      update: { lastActiveAt: now },
    });
  } catch (error) {
    // Two requests at once can both try to create the row; one is enough
    const expected = error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2021"].includes(error.code);
    if (!expected) console.error("Last activity could not be saved", error);
  }
}

// Adds a manager and records who did it. Returns the temporary password, which
// isn't stored anywhere, or null if the email already has an account.
// `propertyIds` null means every property of the company; ones of another
// company are left out.
export async function createManager(input: {
  name: string;
  email: string;
  companyId: string;
  actorEmail: string;
  propertyIds: string[] | null;
}): Promise<string | null> {
  const { name, email, companyId, actorEmail, propertyIds } = input;
  const properties =
    propertyIds &&
    (await prisma.property.findMany({
      where: { id: { in: propertyIds }, companyId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }));
  const password = generateTempPassword();
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: "MANAGER",
        companyId,
        events: {
          create: {
            action: "CREATED",
            userEmail: email,
            actorEmail,
            reason: describeAccess(properties && properties.map((p) => p.name)),
          },
        },
        ...(properties && {
          managerLimit: { create: {} },
          propertyAccess: { create: properties.map((p) => ({ propertyId: p.id })) },
        }),
      },
    });
    return password;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

// Which of these accounts are managers who were removed from their company
export async function getRemoved(userIds: string[]): Promise<Set<string>> {
  try {
    const rows = await prisma.removedManager.findMany({ where: { userId: { in: userIds } }, select: { userId: true } });
    return new Set(rows.map((r) => r.userId));
  } catch (error) {
    // The app can go live a few minutes before the migration
    if (tablesMissing(error)) return new Set();
    throw error;
  }
}

// For the history. A tenant may have no address, see lib/tenant-contact.ts
const labelFor = (user: { name: string; email: string | null }) => user.email ?? (user.name || "A tenant without a name");

export type ChangeResult = "ok" | "not_found" | "self" | "not_admin" | "unchanged";

// Disables or enables an account and records who did it
export async function setAccountDisabled(input: {
  actorId: string;
  userId: string;
  disabled: boolean;
  reason?: string | null;
}): Promise<ChangeResult> {
  const { actorId, userId, disabled } = input;
  if (actorId === userId) return "self";
  // Looked up first, because the table may not be there yet
  const removed = !disabled && (await getRemoved([userId])).has(userId);

  return prisma.$transaction(async (tx) => {
    // Admins take turns here. Otherwise two admins disabling each other at the
    // same moment could leave nobody able to sign in.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "id" FOR UPDATE`;
    const select = { id: true, name: true, email: true, role: true, accountState: { select: { disabledAt: true } } } as const;
    const actor = await tx.user.findUnique({ where: { id: actorId }, select });
    if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";

    const user = await tx.user.findUnique({ where: { id: userId }, select });
    if (!user) return "not_found";
    if (!!user.accountState?.disabledAt === disabled) return "unchanged";

    const disabledAt = disabled ? new Date() : null;
    await tx.accountState.upsert({
      where: { userId },
      create: { userId, disabledAt },
      update: { disabledAt },
    });
    // Enabling a manager who was removed from their company puts them back
    if (removed) await tx.removedManager.deleteMany({ where: { userId } });
    // Sign-in links already in their inbox stop working too
    if (disabled) await tx.loginToken.deleteMany({ where: { userId } });
    await tx.accountEvent.create({
      data: {
        action: disabled ? "DISABLED" : "ENABLED",
        userId,
        userEmail: labelFor(user),
        actorEmail: actor.email!,
        reason: input.reason || null,
      },
    });
    return "ok";
  });
}

export type ResetTwoStepResult = "ok" | "not_found" | "not_admin" | "not_set_up" | "not_ready";

// For someone who lost their device and their recovery codes. Signs them out,
// so whoever has the lost device is out too, and records who did it. Admins
// can't do this to each other: see two-step:reset in the README.
export async function resetTwoStep(input: { actorId: string; userId: string; reason?: string | null }): Promise<ResetTwoStepResult> {
  const { actorId, userId } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { email: true, role: true, accountState: { select: { disabledAt: true } } },
      });
      if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";
      const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, email: true, role: true } });
      if (!user || user.role === "ADMIN") return "not_found";

      // The history can only hold this once this table exists (same migration)
      await tx.passkey.count({ where: { userId } });
      const { count } = await tx.twoStep.deleteMany({ where: { userId } });
      if (count === 0) return "not_set_up";
      await endSessions(tx, userId, null);
      await tx.accountEvent.create({
        data: { action: "TWO_STEP_RESET", userId, userEmail: labelFor(user), actorEmail: actor.email!, reason: input.reason || null },
      });
      return "ok";
    });
  } catch (error) {
    if (tablesMissing(error)) return "not_ready";
    throw error;
  }
}
