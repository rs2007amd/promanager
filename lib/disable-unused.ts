import { getCompanyPlace } from "./company-place";
import { sendEmail } from "./email";
import { Prisma } from "./generated/prisma/client";
import { disableDate, INACTIVE_DAYS, inactivityStep, type Usage } from "./inactivity";
import { buildInactivityEmail } from "./inactivity-email";
import { prisma } from "./prisma";
import { dayAt } from "./time-zone";

// Shown in the history in place of an admin's email
export const AUTOMATIC_ACTOR = "Automatic check";

// Keeps one run short; anyone left over is warned the next day
const MAX_WARNINGS = 50;

export const usageSelect = {
  role: true,
  createdAt: true,
  accountState: { select: { disabledAt: true, lastActiveAt: true } },
  inactivityWarning: { select: { sentAt: true } },
  events: { where: { action: "ENABLED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
} satisfies Prisma.UserSelect;

export function toUsage(user: Prisma.UserGetPayload<{ select: typeof usageSelect }>): Usage {
  return {
    role: user.role,
    createdAt: user.createdAt,
    lastActiveAt: user.accountState?.lastActiveAt ?? null,
    lastEnabledAt: user.events[0]?.createdAt ?? null,
    warnedAt: user.inactivityWarning?.sentAt ?? null,
  };
}

// Enabled managers, and enabled tenants who don't need their account: no
// active or upcoming lease, and no rent left to pay. Not while their company is
// disabled, when managers can't sign in to show they use it. Without an address
// there is no account to sign in to yet.
export const canBeUnused = {
  email: { not: null },
  company: { disabled: null },
  NOT: { accountState: { disabledAt: { not: null } } },
  OR: [
    { role: "MANAGER" },
    {
      role: "TENANT",
      NOT: {
        tenant: {
          leases: {
            some: {
              OR: [{ status: { in: ["ACTIVE", "PENDING"] } }, { payments: { some: { status: { not: "PAID" } } } }],
            },
          },
        },
      },
    },
  ],
} satisfies Prisma.UserWhereInput;

// Runs once a day. Warns people whose account is about to count as unused,
// and disables accounts whose owner was warned and still didn't come back.
// Without a warning that was really sent, nothing is ever disabled.
export async function disableUnused(now = new Date(), only: Prisma.UserWhereInput = {}) {
  const result = { warned: 0, disabled: 0, notConfigured: 0, failed: 0 };

  // With no admin able to sign in, nobody could turn an account back on
  const admins = await prisma.user.count({
    where: { role: "ADMIN", NOT: { accountState: { disabledAt: { not: null } } } },
  });
  if (admins === 0) return result;

  const users = await prisma.user.findMany({
    where: { AND: [canBeUnused, only] },
    select: { id: true, name: true, email: true, companyId: true, ...usageSelect },
  });
  const loginUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/login`;

  for (const user of users) {
    const usage = toUsage(user);
    const step = inactivityStep(usage, now);
    try {
      if (step === "disable") {
        if (await disableIfStillUnused(user.id, now)) result.disabled++;
      } else if (step === "warn" && result.warned < MAX_WARNINGS) {
        const disableAt = disableDate({ ...usage, warnedAt: now }) ?? now;
        const label = dayAt(disableAt, await getCompanyPlace(user.companyId));
        const email = buildInactivityEmail({ name: user.name, disableDateLabel: label, loginUrl });
        const { sent } = await sendEmail({ to: user.email!, ...email });
        if (!sent) {
          result.notConfigured++;
          continue;
        }
        // Saved only after sending. If this fails they may get a second
        // email, which is better than being disabled without one.
        await prisma.inactivityWarning.upsert({
          where: { userId: user.id },
          create: { userId: user.id, sentAt: now },
          update: { sentAt: now },
        });
        result.warned++;
      }
    } catch (error) {
      // One account's problem must not stop the others; tried again tomorrow
      console.error("Unused account check failed for", user.id, error);
      result.failed++;
    }
  }

  return result;
}

// Checks again inside a transaction that holds the account's status, in case
// the person came back, or got a lease, since the list was read
export async function disableIfStillUnused(userId: string, now: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.accountState.upsert({ where: { userId }, create: { userId }, update: {} });
    await tx.$queryRaw`SELECT "userId" FROM "AccountState" WHERE "userId" = ${userId} FOR UPDATE`;

    const user = await tx.user.findFirst({
      where: { AND: [canBeUnused, { id: userId }] },
      select: { email: true, ...usageSelect },
    });
    if (!user || user.role === "ADMIN" || inactivityStep(toUsage(user), now) !== "disable") return false;

    await tx.accountState.update({ where: { userId }, data: { disabledAt: now } });
    await tx.loginToken.deleteMany({ where: { userId } });
    await tx.accountEvent.create({
      data: {
        action: "DISABLED",
        userId,
        userEmail: user.email!,
        actorEmail: AUTOMATIC_ACTOR,
        reason: `Not used for ${INACTIVE_DAYS[user.role]} days`,
      },
    });
    return true;
  });
}
