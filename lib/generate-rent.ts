import type { Prisma } from "@/lib/generated/prisma/client";
import { monthStart } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

// Adds this month's rent charge to every active lease. Safe to run twice.
// Disabled companies are skipped. Each company is done on its own, so a problem with one doesn't stop the others.
export async function generateRent(now = new Date(), only: Prisma.CompanyWhereInput = {}) {
  const period = monthStart(now);
  const year = period.getUTCFullYear();
  const month = period.getUTCMonth();
  const monthEnd = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59));

  const result = { created: 0, failed: 0 };
  const companies = await prisma.company.findMany({ where: { AND: [only, { disabled: null }] }, select: { id: true } });

  for (const { id: companyId } of companies) {
    try {
      // Active leases that cover at least part of this month
      const leases = await prisma.lease.findMany({
        where: {
          status: "ACTIVE",
          startDate: { lte: monthEnd },
          endDate: { gte: period },
          unit: { property: { companyId } },
        },
        select: { id: true, rentAmount: true, dueDay: true },
      });

      const { count } = await prisma.payment.createMany({
        data: leases.map((l) => ({
          leaseId: l.id,
          amount: l.rentAmount,
          periodMonth: period,
          dueDate: new Date(Date.UTC(year, month, l.dueDay)),
          status: "PENDING" as const,
        })),
        skipDuplicates: true,
      });
      result.created += count;
    } catch (error) {
      console.error("Rent could not be added for company", companyId, error);
      result.failed++;
    }
  }

  return result;
}
