import { refreshVerifying } from "@/lib/bank-verification";
import { activeUnits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import type { ManagerFilters } from "@/lib/property-access";
import { isOverdue } from "@/lib/time-zone";

export async function getDashboardStats(mine: ManagerFilters) {
  const now = new Date();
  const [active] = await Promise.all([activeUnits(mine.companyId), refreshVerifying(mine.payment)]);
  const [totalProperties, occupiedUnits, vacantUnits, pastDue] =
    await Promise.all([
      prisma.property.count({ where: mine.property }),
      prisma.unit.count({ where: { ...mine.unit, status: "OCCUPIED" } }),
      prisma.unit.count({ where: { ...mine.unit, ...active, status: "VACANT" } }),
      prisma.payment.findMany({
        where: {
          ...mine.payment,
          // Not "in", which would fail in the minutes before a migration adds a status
          status: { notIn: ["PAID", "REFUNDED", "PROCESSING"] },
          dueDate: { lt: now },
        },
        include: {
          lease: {
            include: {
              tenant: { include: { user: { select: { name: true, email: true } } } },
              unit: { include: { property: { select: { name: true, state: true, zip: true } } } },
            },
          },
        },
        orderBy: { dueDate: "asc" },
      }),
    ]);

  // The day may not be over yet where the property is
  const overduePayments = pastDue.filter((p) => isOverdue(p.dueDate, p.lease.unit.property, now));
  const overdueTotal = overduePayments.reduce(
    (sum, p) => sum + Number(p.amount),
    0
  );

  return {
    totalProperties,
    occupiedUnits,
    vacantUnits,
    overdueCount: overduePayments.length,
    overdueTotal,
    overduePayments,
  };
}
