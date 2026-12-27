import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// While a company is disabled its managers can't sign in, and its tenants can
// only look. Rent charges and reminder emails stop.

// Disabled companies and since when. Before the migration that adds the table
// has run, none are.
export async function getDisabledCompanies(): Promise<Map<string, Date>> {
  try {
    return new Map((await prisma.disabledCompany.findMany()).map((c) => [c.companyId, c.disabledAt]));
  } catch (error) {
    if (tablesMissing(error)) return new Map();
    throw error;
  }
}

export async function isCompanyDisabled(companyId: string): Promise<boolean> {
  return (await getDisabledCompanies()).has(companyId);
}

// For a tenant's own pages and requests
export async function getTenantCompany(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { company: { select: { id: true, name: true, onlinePayments: true } } },
  });
  if (!user?.company) return null;
  const disabled = await isCompanyDisabled(user.company.id);
  return { ...user.company, disabled, canPayOnline: user.company.onlinePayments && !disabled };
}
