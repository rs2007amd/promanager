import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// The address a company wants its tenants to write to, shown in the emails they
// get. Without one, emails name only the company.

// The app can go live a few minutes before the migration that adds these
export async function getContactEmails(companyIds: string[]): Promise<Map<string, string>> {
  const rows = await prisma.companyContact.findMany({ where: { companyId: { in: [...new Set(companyIds)] } } }).catch((error) => {
    if (tablesMissing(error)) return [];
    throw error;
  });
  return new Map(rows.map((r) => [r.companyId, r.email]));
}

export const getContactEmail = async (companyId: string): Promise<string | null> => (await getContactEmails([companyId])).get(companyId) ?? null;

// Who to contact: "Acme Homes (office@acme.com)"
export const contactOf = (company: string, email: string | null | undefined): string => (email ? `${company} (${email})` : company);
