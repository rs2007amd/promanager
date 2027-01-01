import { monthStart } from "@/lib/dates";
import { isLeaseExpired } from "@/lib/expiry";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayAt } from "@/lib/time-zone";

// Ends every active lease whose end date has passed, where its property is, and frees its unit.
// Safe to run repeatedly: each lease is changed only if it is still ACTIVE.
// Covers every company; a lease that can't be ended doesn't stop the others.
export async function expireLeases(now = new Date(), only: Prisma.CompanyWhereInput = {}) {
  const ending = await prisma.lease.findMany({
    where: { status: "ACTIVE", endDate: { lt: now }, unit: { property: { company: only } } },
    select: { id: true, unitId: true, endDate: true, unit: { select: { property: { select: { state: true, zip: true } } } } },
  });

  const result = { ended: 0, failed: 0 };

  for (const lease of ending) {
    const today = todayAt(lease.unit.property, now);
    if (!isLeaseExpired(lease.endDate, today)) continue;
    try {
      if (await endLease(lease, today)) result.ended++;
    } catch (error) {
      console.error("Lease could not be ended", lease.id, error);
      result.failed++;
    }
  }

  return result;
}

// One transaction per lease: either everything changes or nothing does
function endLease(lease: { id: string; unitId: string }, today: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const result = await tx.lease.updateMany({
      where: { id: lease.id, status: "ACTIVE" },
      data: { status: "ENDED" },
    });
    if (result.count === 0) return false; // someone ended it already

    // Only free the unit if no other active lease uses it
    const stillInUse = await tx.lease.count({
      where: { unitId: lease.unitId, status: "ACTIVE" },
    });
    if (stillInUse === 0) {
      await tx.unit.update({
        where: { id: lease.unitId },
        data: { status: "VACANT" },
      });
    }

    // Drop charges for future months. Past unpaid charges stay on record.
    await tx.payment.deleteMany({
      where: {
        leaseId: lease.id,
        status: "PENDING",
        periodMonth: { gt: monthStart(today) },
      },
    });

    return true;
  });
}
