import type { Prisma } from "@/lib/generated/prisma/client";
import { monthStart } from "@/lib/dates";
import { dueDateFor } from "@/lib/leases";
import { prisma } from "@/lib/prisma";
import { todayAt } from "@/lib/time-zone";

// Adds this month's rent charge to every active lease. Safe to run twice. The
// month is the one at the property. The job runs on the 1st at 11:00 UTC, when
// it is the 1st in every US state: any earlier, and a lease added late on the
// last evening of a month in the west would miss the next month.
// Disabled companies are skipped. Each company is done on its own, so a problem with one doesn't stop the others.
export async function generateRent(now = new Date(), only: Prisma.CompanyWhereInput = {}) {
  const result = { created: 0, failed: 0 };
  const companies = await prisma.company.findMany({ where: { AND: [only, { disabled: null }] }, select: { id: true } });

  for (const { id: companyId } of companies) {
    try {
      const leases = await prisma.lease.findMany({
        where: {
          status: "ACTIVE",
          unit: { property: { companyId } },
        },
        select: { id: true, rentAmount: true, dueDay: true, startDate: true, endDate: true, unit: { select: { property: { select: { state: true, zip: true } } } } },
      });

      const { count } = await prisma.payment.createMany({
        data: leases.flatMap((l) => {
          const period = monthStart(todayAt(l.unit.property, now));
          // Only leases that cover at least part of this month
          if (monthStart(l.startDate) > period || l.endDate < period) return [];
          return [{ leaseId: l.id, amount: l.rentAmount, periodMonth: period, dueDate: dueDateFor(period, l.dueDay), status: "PENDING" as const }];
        }),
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
