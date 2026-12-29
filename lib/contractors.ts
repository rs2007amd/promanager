import { z } from "zod";
import type { Prisma } from "./generated/prisma/client";
import { recordWork, type Actor } from "./jobs";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";
import { tradeOptions, trades } from "./trades";
import type { Trade } from "./generated/prisma/enums";

// Each company's own list of contractors. All its managers share it.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "Too long")
    .transform((v) => v || null);

export const contractorSchema = z.object({
  name: z.string().trim().min(2, "At least 2 characters").max(100, "Too long"),
  trade: z.enum(Object.keys(trades) as [Trade, ...Trade[]], "Choose a trade"),
  phone: z.string().trim().min(5, "Enter a phone number").max(30, "Too long"),
  email: z.union([z.literal("").transform(() => null), z.email("Enter a valid email address")]),
  notes: optional(2000),
  licenseNumber: optional(60),
  insuranceExpiresAt: z.union([z.literal("").transform(() => null), z.iso.date("Choose a date").transform((d) => new Date(`${d}T00:00:00Z`))]),
});
export type ContractorData = z.infer<typeof contractorSchema>;

export async function listContractors(companyId: string, search = "") {
  const q = search.trim();
  const byTrade = tradeOptions.filter((t) => t.label.toLowerCase().includes(q.toLowerCase())).map((t) => t.value);
  try {
    return await prisma.contractor.findMany({
      where: { companyId, removedAt: null, ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { trade: { in: byTrade } }] }) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  } catch (error) {
    if (tablesMissing(error)) return [];
    throw error;
  }
}

export async function addContractor(companyId: string, actor: Actor, data: ContractorData): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const { id } = await tx.contractor.create({ data: { ...data, companyId } });
    await recordWork(tx, "CONTRACTOR_ADDED", { companyId, contractorId: id, actorId: actor.id, actorName: actor.name, detail: data.name });
    return id;
  });
}

async function lock(tx: Prisma.TransactionClient, companyId: string, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Contractor" WHERE "id" = ${id} FOR UPDATE`;
  return tx.contractor.findFirst({ where: { id, companyId, removedAt: null } });
}

const fieldNames: Record<keyof ContractorData, string> = {
  name: "name",
  trade: "trade",
  phone: "phone",
  email: "email",
  notes: "notes",
  licenseNumber: "license number",
  insuranceExpiresAt: "insurance date",
};

// A new email address ends the links sent to the old one
export async function changeContractor(companyId: string, actor: Actor, id: string, data: ContractorData): Promise<{ linksEnded: number } | null> {
  return prisma.$transaction(async (tx) => {
    const before = await lock(tx, companyId, id);
    if (!before) return null;
    const same = (key: keyof ContractorData) => String(before[key]?.valueOf()) === String(data[key]?.valueOf());
    const changed = (Object.keys(fieldNames) as (keyof ContractorData)[]).filter((key) => !same(key));
    if (changed.length === 0) return { linksEnded: 0 };
    await tx.contractor.update({ where: { id }, data });
    await recordWork(tx, "CONTRACTOR_CHANGED", { companyId, contractorId: id, actorId: actor.id, actorName: actor.name, detail: `${data.name}: ${changed.map((key) => fieldNames[key]).join(", ")}` });
    if (!changed.includes("email")) return { linksEnded: 0 };
    const { count } = await tx.job.updateMany({
      where: { contractorId: id, linkHash: { not: null }, request: { status: "IN_PROGRESS" } },
      data: { linkHash: null, linkExpiresAt: null },
    });
    return { linksEnded: count };
  });
}

// Refused while they have work to do. Past jobs keep their name.
export async function removeContractor(companyId: string, actor: Actor, id: string): Promise<"ok" | "not_found" | "busy"> {
  return prisma.$transaction(async (tx) => {
    const contractor = await lock(tx, companyId, id);
    if (!contractor) return "not_found";
    if ((await tx.job.count({ where: { contractorId: id, request: { status: "IN_PROGRESS" } } })) > 0) return "busy";
    await tx.contractor.update({ where: { id }, data: { removedAt: new Date() } });
    await recordWork(tx, "CONTRACTOR_REMOVED", { companyId, contractorId: id, actorId: actor.id, actorName: actor.name, detail: contractor.name });
    return "ok";
  });
}
