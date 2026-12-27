import { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";

// Companies are added and renamed by admins only; callers check that.

export type CompanyResult = "ok" | "not_found" | "taken" | "bad_owner";

const nameTaken = async (name: string, exceptId?: string) =>
  (await prisma.company.count({
    where: { name: { equals: name, mode: "insensitive" }, NOT: { id: exceptId ?? "" } },
  })) > 0;

const isDuplicate = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// New companies can't take rent online: it would go to the site's one Stripe account
export async function addCompany(name: string): Promise<CompanyResult> {
  if (await nameTaken(name)) return "taken";
  try {
    await prisma.company.create({ data: { name } });
    return "ok";
  } catch (error) {
    if (isDuplicate(error)) return "taken";
    throw error;
  }
}

// Who can be recorded as a company's owner: its own managers, and admins
export const canOwn = (companyId: string) =>
  ({
    OR: [{ role: "ADMIN" }, { role: "MANAGER", companyId }],
    NOT: { accountState: { disabledAt: { not: null } } },
  }) satisfies Prisma.UserWhereInput;

export async function changeCompany(input: { id: string; name: string; ownerId: string | null }): Promise<CompanyResult> {
  const { id, name, ownerId } = input;
  const company = await prisma.company.findUnique({ where: { id }, select: { ownerId: true } });
  if (!company) return "not_found";
  if (await nameTaken(name, id)) return "taken";
  // An owner who was disabled since may stay
  if (ownerId && ownerId !== company.ownerId && !(await prisma.user.count({ where: { AND: [canOwn(id), { id: ownerId }] } }))) {
    return "bad_owner";
  }
  try {
    await prisma.company.update({ where: { id }, data: { name, ownerId } });
    return "ok";
  } catch (error) {
    if (isDuplicate(error)) return "taken";
    throw error;
  }
}
