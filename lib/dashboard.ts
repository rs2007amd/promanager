import { activeUnits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import type { ManagerFilters } from "@/lib/property-access";

export async function getDashboardStats(mine: ManagerFilters) {
  const active = await activeUnits(mine.companyId);
  const [totalProperties, occupiedUnits, vacantUnits, overduePayments] =
    await Promise.all([
      prisma.property.count({ where: mine.property }),
      prisma.unit.count({ where: { ...mine.unit, status: "OCCUPIED" } }),
      prisma.unit.count({ where: { ...mine.unit, ...active, status: "VACANT" } }),
      prisma.payment.findMany({
        where: {
          ...mine.payment,
          status: { in: ["PENDING", "FAILED"] },
          dueDate: { lt: new Date() },
        },
        include: {
          lease: {
            include: {
              tenant: { include: { user: { select: { name: true, email: true } } } },
              unit: { include: { property: { select: { name: true } } } },
            },
          },
        },
        orderBy: { dueDate: "asc" },
      }),
    ]);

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
