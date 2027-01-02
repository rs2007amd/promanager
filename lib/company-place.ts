import { prisma } from "./prisma";
import type { Place } from "./time-zone";

// Where a company is, for days that aren't about one property: where its first
// property is. Without any, its time zone is Eastern.
const unknown: Place = { state: "", zip: "" };

export async function getCompanyPlaces(companyIds: string[]): Promise<(companyId: string) => Place> {
  const first = await prisma.property.findMany({
    where: { companyId: { in: companyIds } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    distinct: ["companyId"],
    select: { companyId: true, state: true, zip: true },
  });
  const places = new Map(first.map((p) => [p.companyId, { state: p.state, zip: p.zip }]));
  return (companyId) => places.get(companyId) ?? unknown;
}

export const getCompanyPlace = async (companyId: string | null): Promise<Place> => (companyId ? (await getCompanyPlaces([companyId]))(companyId) : unknown);
