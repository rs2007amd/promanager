import { prisma } from "./prisma";
import type { Role } from "./roles";

// For database tests: the id of the company with this name, made if needed.
// Admins don't have one.
export async function testCompany(name: string, role: Role = "MANAGER"): Promise<string | null> {
  if (role === "ADMIN") return null;
  await prisma.company.createMany({ data: { name }, skipDuplicates: true });
  return (await prisma.company.findUniqueOrThrow({ where: { name } })).id;
}
