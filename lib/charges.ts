import { prisma } from "./prisma";

// A charge is a month's rent, or a one-off one without a month (OneOffCharge)

// "$850", or "$75.50" when there are cents
export function money(amount: number): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// What each charge is for: "January 2027", or a one-off charge's description.
// The extra table is only read when there is a one-off charge, so this also
// works in the minutes before the migration has run.
export async function nameCharges(charges: { id: string; periodMonth: Date | null }[]): Promise<Map<string, string>> {
  const oneOff = charges.filter((c) => !c.periodMonth).map((c) => c.id);
  const rows = oneOff.length ? await prisma.oneOffCharge.findMany({ where: { paymentId: { in: oneOff } }, select: { paymentId: true, description: true } }) : [];
  const names = new Map(rows.map((r) => [r.paymentId, r.description]));
  for (const { id, periodMonth } of charges) {
    if (periodMonth) names.set(id, periodMonth.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }));
    else if (!names.has(id)) names.set(id, "Other charge");
  }
  return names;
}
