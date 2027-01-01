import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// A charge is a month's rent, or a one-off one without a month (OneOffCharge)

// "$850", or "$75.50" when there are cents
export function money(amount: number): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// How a charge was paid, in plain words. Stripe's names are stored as they are;
// older payments may have been made with Link, which the app no longer offers.
export function methodLabel(method: string): string {
  return { us_bank_account: "bank", link: "card" }[method] ?? method;
}

// What each charge is for: "January 2027", or a one-off charge's description.
// The extra table is only read when there is a one-off charge, so this also
// works in the minutes before the migration has run.
export async function nameCharges(charges: { id: string; periodMonth: Date | null }[]): Promise<Map<string, string>> {
  const oneOff = charges.filter((c) => !c.periodMonth).map((c) => c.id);
  const rows = oneOff.length ? await prisma.oneOffCharge.findMany({ where: { paymentId: { in: oneOff } }, select: { paymentId: true, description: true } }) : [];
  const names = new Map(rows.map((r) => [r.paymentId!, r.description]));
  for (const { id, periodMonth } of charges) {
    if (periodMonth) names.set(id, periodMonth.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }));
    else if (!names.has(id)) names.set(id, "Other charge");
  }
  return names;
}

export type ChargeEvent = { key: string; at: Date; who: string; what: string; warning?: string };

// Who added and cancelled which one-off charge on a lease, newest first. Empty
// before the migration has run.
export async function getChargeHistory(leaseId: string): Promise<ChargeEvent[]> {
  try {
    const rows = await prisma.oneOffCharge.findMany({ where: { leaseId } });
    return rows
      .flatMap((r): ChargeEvent[] => {
        const charge = `${r.description}, ${money(Number(r.amount))}`;
        const due = r.dueDate.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
        const added = { key: r.id, at: r.createdAt, who: r.addedByName, what: `added a charge: ${charge}, due ${due}` };
        if (!r.cancelledAt) return [added];
        return [
          added,
          {
            key: `${r.id}-cancelled`,
            at: r.cancelledAt,
            who: r.cancelledByName ?? "A manager",
            what: `cancelled the charge: ${charge}`,
            warning: r.cancelEmailed ? undefined : "We couldn't email the tenant about this, so please tell them.",
          },
        ];
      })
      .sort((x, y) => y.at.getTime() - x.at.getTime());
  } catch (error) {
    if (tablesMissing(error)) return [];
    throw error;
  }
}
