import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getManagerFilters } from "@/lib/property-access";
import { needsTwoStep } from "@/lib/roles";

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

export async function requireAdmin() {
  const session = await auth();
  if (session?.user.role !== "ADMIN") throw new Error("Forbidden");
  return session;
}

// Anyone with two-step login, for managing their own
export async function requireTwoStepUser() {
  const session = await auth();
  if (!session || !needsTwoStep(session.user.role)) throw new Error("Forbidden");
  return session;
}

export async function requireLeaseAccess(leaseId: string) {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");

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
