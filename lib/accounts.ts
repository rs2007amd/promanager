import bcrypt from "bcryptjs";
import { Prisma } from "./generated/prisma/client";
import { generateTempPassword } from "./passwords";
import { prisma } from "./prisma";
import { describeAccess } from "./property-access";
import type { Role } from "./roles";

// Turning accounts off and on, and remembering when each was last used.

const TOUCH_EVERY_MS = 60 * 60_000;

type Account = {
  role: Role;
  disabledAt: Date | null;
  lastActiveAt: Date | null;
  passwordChange: { changedAt: Date; keptSignIn: Date } | null;
};

const accountSelect = {
  role: true,
  accountState: { select: { disabledAt: true, lastActiveAt: true } },
  passwordChange: { select: { changedAt: true, keptSignIn: true } },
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
  };
}

export async function isDisabled(userId: string): Promise<boolean> {
  return !!(await getAccount(userId))?.disabledAt;
}

// Runs for every signed-in request. False ends the session: the account (or a
// manager's company) was disabled, the account was deleted, its role changed, or its password was changed in
// another session.
export async function sessionStillValid(
  userId: string,
  role: unknown,
  { signedIn, signedInAt, now = new Date() }: { signedIn: boolean; signedInAt: number; now?: Date }
): Promise<boolean> {
  const account = await getAccount(userId);
  if (!account || account.disabledAt || account.role !== role) return false;
  const change = account.passwordChange;
  if (change && signedInAt <= change.changedAt.getTime() && signedInAt !== change.keptSignIn.getTime()) return false;
  // Half a sign-in is not using the account
  if (signedIn) await noteActivity(userId, account, now);
  return true;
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

  return prisma.$transaction(async (tx) => {
    // Admins take turns here. Otherwise two admins disabling each other at the
    // same moment could leave nobody able to sign in.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "id" FOR UPDATE`;
    const select = { id: true, email: true, role: true, accountState: { select: { disabledAt: true } } } as const;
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
    // Sign-in links already in their inbox stop working too
    if (disabled) await tx.loginToken.deleteMany({ where: { userId } });
    await tx.accountEvent.create({
      data: {
        action: disabled ? "DISABLED" : "ENABLED",
        userId,
        userEmail: user.email,
        actorEmail: actor.email,
        reason: input.reason || null,
      },
    });
    return "ok";
  });
}
