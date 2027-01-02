import { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";

// Which properties a manager may see and change: only ones of their own company.
// A manager with no ManagerLimit row has all of those, including ones added later.

// The app can go live a few minutes before the migration that adds a table
export function tablesMissing(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

// Filters that match only what this manager may work with. Every query on a
// manager's behalf needs one, reads and writes alike.
export function filtersFor(userId: string, companyId: string, limited: boolean) {
  // Prisma ignores a filter that is undefined, which would show every company
  if (!companyId) throw new Error("Forbidden");

  const property = {
    companyId,
    ...(limited && { access: { some: { userId } } }),
  } satisfies Prisma.PropertyWhereInput;
  const unit = { property } satisfies Prisma.UnitWhereInput;
  const lease = { unit } satisfies Prisma.LeaseWhereInput;
  const payment = { lease } satisfies Prisma.PaymentWhereInput;
  const request = { unit } satisfies Prisma.MaintenanceRequestWhereInput;

  // Limited: tenants who lease, or have leased, at one of the properties.
  // Someone who never had a lease is seen only by the manager who added them.
  const tenant = {
    user: { companyId },
    ...(limited && {
      OR: [{ leases: { some: lease } }, { leases: { none: {} }, addition: { managerId: userId } }],
    }),
  } satisfies Prisma.TenantWhereInput;

  // Changing someone's email or password gives control of their account, so not
  // while they lease at a property this manager doesn't have
  const editableTenant = (limited
    ? {
        AND: [
          tenant,
          {
            leases: {
              none: { status: { in: ["ACTIVE", "PENDING"] }, unit: { property: { access: { none: { userId } } } } },
            },
          },
        ],
      }
    : tenant) satisfies Prisma.TenantWhereInput;

  return { userId, companyId, limited, property, unit, lease, payment, request, tenant, editableTenant };
}

export type ManagerFilters = ReturnType<typeof filtersFor>;

// Always from the database, never from the session, the page or a form. If the
// company can't be read this throws, and access is refused.
export async function getManagerFilters(userId: string): Promise<ManagerFilters> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, companyId: true, managerLimit: true },
  });
  if (user?.role !== "MANAGER" || !user.companyId) throw new Error("Forbidden");
  return filtersFor(userId, user.companyId, !!user.managerLimit);
}

// The ids of the only properties a manager has, or null for all of their company's
export async function getManagerProperties(userId: string): Promise<string[] | null> {
  if ((await prisma.managerLimit.count({ where: { userId } })) === 0) return null;
  const rows = await prisma.propertyAccess.findMany({ where: { userId }, select: { propertyId: true } });
  return rows.map((r) => r.propertyId);
}

// For the account history
export function describeAccess(names: string[] | null): string {
  if (!names) return "All properties";
  return names.length ? `Only ${names.join(", ")}` : "No properties";
}

export type AccessResult = "ok" | "not_found" | "not_admin" | "owner" | "unchanged" | "not_ready";

// Sets which properties a manager has and records who did it. `selected` null
// means all. Properties of another company are left out. `shown` is what the admin could choose from: a property added
// since their page loaded is left as it is.
export async function setManagerProperties(input: {
  actorId: string;
  managerId: string;
  selected: string[] | null;
  shown: string[];
}): Promise<AccessResult> {
  const { actorId, managerId, selected, shown } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      // Changes to one manager take turns
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${managerId} FOR UPDATE`;
      const select = { email: true, role: true, companyId: true, accountState: { select: { disabledAt: true } } } as const;
      const actor = await tx.user.findUnique({ where: { id: actorId }, select });
      if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";
      const manager = await tx.user.findUnique({ where: { id: managerId }, select });
      if (manager?.role !== "MANAGER" || !manager.companyId) return "not_found";
      // An owner always has them all
      if (selected && (await tx.company.count({ where: { ownerId: managerId } })) > 0) return "owner";

      const where = { userId: managerId };
      const wasLimited = (await tx.managerLimit.count({ where })) > 0;
      const before = wasLimited ? (await tx.propertyAccess.findMany({ where })).map((r) => r.propertyId) : [];

      let names: string[] | null = null;
      if (!selected) {
        if (!wasLimited) return "unchanged";
        await tx.managerLimit.delete({ where });
        await tx.propertyAccess.deleteMany({ where });
      } else {
        const keep = before.filter((id) => !shown.includes(id));
        const after = await tx.property.findMany({
          where: { id: { in: [...keep, ...selected] }, companyId: manager.companyId },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        });
        if (wasLimited && after.length === before.length && after.every((p) => before.includes(p.id))) return "unchanged";
        await tx.managerLimit.upsert({ where, create: where, update: {} });
        await tx.propertyAccess.deleteMany({ where });
        await tx.propertyAccess.createMany({ data: after.map((p) => ({ ...where, propertyId: p.id })) });
        names = after.map((p) => p.name);
      }

      await tx.accountEvent.create({
        data: {
          action: "ACCESS_CHANGED",
          userId: managerId,
          userEmail: manager.email!,
          actorEmail: actor.email!,
          reason: describeAccess(names),
        },
      });
      return "ok";
    });
  } catch (error) {
    if (tablesMissing(error)) return "not_ready";
    throw error;
  }
}

// Everyone who can work with a property, for its page
export async function getPropertyManagers({ id: propertyId, companyId }: { id: string; companyId: string }) {
  const managers = await prisma.user.findMany({
    where: {
      role: "MANAGER",
      companyId,
      NOT: { accountState: { disabledAt: { not: null } } },
      OR: [{ managerLimit: null }, { propertyAccess: { some: { propertyId } } }],
    },
    select: { id: true, name: true, managerLimit: true },
    orderBy: { name: "asc" },
  });
  return managers.map((m) => ({ id: m.id, name: m.name, hasAll: !m.managerLimit }));
}

// Who a property can still be shared with: active managers of the same company
// who don't have it yet
export async function getShareChoices({ id: propertyId, companyId }: { id: string; companyId: string }) {
  return prisma.user.findMany({
    where: {
      role: "MANAGER",
      companyId,
      managerLimit: { isNot: null },
      propertyAccess: { none: { propertyId } },
      NOT: { accountState: { disabledAt: { not: null } } },
    },
    select: { name: true, email: true },
    orderBy: { name: "asc" },
  });
}

export type ShareResult = "ok" | "not_found" | "no_manager" | "already";

// Lets a manager give another manager in their company a property they have themselves, and
// records who did it. The property's creator or an admin can take it away again.
export async function shareProperty(input: { actorId: string; propertyId: string; email: string }): Promise<ShareResult> {
  const { actorId, propertyId, email } = input;
  const mine = await getManagerFilters(actorId);

  return prisma.$transaction(async (tx) => {
    // Takes turns with an admin changing the same manager
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${email} FOR UPDATE`;
    const property = await tx.property.findFirst({ where: { ...mine.property, id: propertyId }, select: { name: true } });
    if (!property) return "not_found";

    const manager = await tx.user.findUnique({
      where: { email },
      select: { id: true, role: true, companyId: true, accountState: { select: { disabledAt: true } }, managerLimit: true },
    });
    // One answer for all of these, so this can't be used to look up tenants or
    // another company's managers
    if (manager?.role !== "MANAGER" || manager.companyId !== mine.companyId || manager.accountState?.disabledAt) {
      return "no_manager";
    }

    const access = { userId: manager.id, propertyId };
    if (!manager.managerLimit || (await tx.propertyAccess.count({ where: access })) > 0) return "already";
    await tx.propertyAccess.create({ data: access });

    const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { email: true } });
    await tx.accountEvent.create({
      data: {
        action: "ACCESS_CHANGED",
        userId: manager.id,
        userEmail: email,
        actorEmail: actor.email!,
        reason: `Added ${property.name}, shared by a manager`,
      },
    });
    return "ok";
  });
}

// Who created a property, or null if nobody is recorded
export async function getPropertyCreator(propertyId: string): Promise<string | null> {
  try {
    return (await prisma.propertyCreator.findUnique({ where: { propertyId } }))?.userId ?? null;
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

export type RemoveResult = "ok" | "not_found" | "not_creator" | "self" | "has_all" | "not_shared";

// Lets the manager who created a property take it back from another manager
export async function removeManager(input: {
  actorId: string;
  propertyId: string;
  managerId: string;
}): Promise<RemoveResult> {
  const { actorId, propertyId, managerId } = input;
  const mine = await getManagerFilters(actorId);

  return prisma.$transaction(async (tx) => {
    // Takes turns with an admin or manager changing the same manager
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${managerId} FOR UPDATE`;
    const property = await tx.property.findFirst({
      where: { ...mine.property, id: propertyId },
      select: { name: true, creator: { select: { userId: true } } },
    });
    if (!property) return "not_found";
    if (property.creator?.userId !== actorId) return "not_creator";
    if (managerId === actorId) return "self";

    // An admin gave them every property, so only an admin can change that
    const manager = await tx.user.findUnique({
      where: { id: managerId, companyId: mine.companyId },
      select: { email: true, role: true, managerLimit: true },
    });
    if (manager?.role === "MANAGER" && !manager.managerLimit) return "has_all";
    const removed = await tx.propertyAccess.deleteMany({ where: { userId: managerId, propertyId } });
    if (!manager || removed.count === 0) return "not_shared";

    const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { email: true } });
    await tx.accountEvent.create({
      data: {
        action: "ACCESS_CHANGED",
        userId: managerId,
        userEmail: manager.email!,
        actorEmail: actor.email!,
        reason: `Removed ${property.name}, by the manager who created it`,
      },
    });
    return "ok";
  });
}

export type CreatorResult = "ok" | "not_found" | "not_admin" | "no_manager" | "unchanged" | "not_ready";

// Lets an admin record who created a property, for ones added before that was
// kept or when someone else takes over. They get the property if they don't
// have it. `managerId` null means nobody, so only admins can remove managers.
export async function setPropertyCreator(input: {
  actorId: string;
  propertyId: string;
  managerId: string | null;
}): Promise<CreatorResult> {
  const { actorId, propertyId, managerId } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      if (managerId) await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${managerId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Property" WHERE "id" = ${propertyId} FOR UPDATE`;
      const select = {
        id: true,
        email: true,
        role: true,
        companyId: true,
        accountState: { select: { disabledAt: true } },
        managerLimit: true,
      } as const;
      const actor = await tx.user.findUnique({ where: { id: actorId }, select });
      if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";
      const property = await tx.property.findUnique({
        where: { id: propertyId },
        select: { name: true, companyId: true, creator: { select: { user: { select: { id: true, email: true } } } } },
      });
      if (!property) return "not_found";
      const before = property.creator?.user ?? null;
      if ((before?.id ?? null) === managerId) return "unchanged";

      const record = (user: { id: string; email: string | null }, reason: string) =>
        tx.accountEvent.create({
          data: { action: "ACCESS_CHANGED", userId: user.id, userEmail: user.email!, actorEmail: actor.email!, reason },
        });

      if (managerId) {
        const manager = await tx.user.findUnique({ where: { id: managerId }, select });
        if (manager?.role !== "MANAGER" || manager.companyId !== property.companyId || manager.accountState?.disabledAt) {
          return "no_manager";
        }
        await tx.propertyCreator.upsert({
          where: { propertyId },
          create: { propertyId, userId: managerId },
          update: { userId: managerId },
        });
        if (manager.managerLimit) {
          await tx.propertyAccess.createMany({ data: { userId: managerId, propertyId }, skipDuplicates: true });
        }
        await record(manager, `Now the creator of ${property.name}`);
      } else {
        await tx.propertyCreator.delete({ where: { propertyId } });
      }
      if (before) await record(before, `No longer the creator of ${property.name}`);
      return "ok";
    });
  } catch (error) {
    if (tablesMissing(error)) return "not_ready";
    throw error;
  }
}
