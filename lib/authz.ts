import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getManagerFilters } from "@/lib/property-access";

export async function requireManager() {
  const session = await auth();
  if (!session || session.user.role !== "MANAGER") {
    throw new Error("Forbidden");
  }
  return session;
}

// For everything that touches properties, units, leases, payments, requests or
// tenants: the filters that keep a manager to their own properties
export async function requireManagerFilters() {
  const session = await requireManager();
  return getManagerFilters(session.user.id);
}

// For the header and the Team page. Whether they own it is read from the
// database, like everything about a manager's company.
export async function requireCompany() {
  const { user } = await requireManager();
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { company: { select: { id: true, name: true, ownerId: true } } },
  });
  if (!row?.company) throw new Error("Forbidden");
  const { id, name, ownerId } = row.company;
  return { user, company: { id, name }, isOwner: ownerId === user.id };
}

export async function requireAdmin() {
  const session = await auth();
  if (session?.user.role !== "ADMIN") throw new Error("Forbidden");
  return session;
}

export async function requireTenant() {
  const session = await auth();
  if (session?.user.role !== "TENANT") throw new Error("Forbidden");
  return session;
}

// Any role, for managing their own account. Not half a sign-in.
export async function requireSignedIn() {
  const session = await auth();
  if (!session || session.user.role === "TWO_STEP_PENDING") throw new Error("Forbidden");
  return session;
}

export async function requireLeaseAccess(leaseId: string) {
  const session = await requireSignedIn();

  // Managers may touch leases at their properties, tenants only their own
  const allowed =
    session.user.role === "MANAGER"
      ? (await getManagerFilters(session.user.id)).lease
      : { tenant: { userId: session.user.id } };
  const lease = await prisma.lease.findFirst({
    where: { ...allowed, id: leaseId },
    select: { id: true },
  });
  if (!lease) throw new Error("Forbidden");
  return session;
}
