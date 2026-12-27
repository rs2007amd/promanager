"use server";

import { Prisma } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireManagerFilters } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import type { FormState } from "@/lib/form-state";
import { removeManager, shareProperty, tablesMissing, type RemoveResult } from "@/lib/property-access";
import { propertySchema, unitSchema } from "@/lib/validation/property";
import { managerSchema } from "@/lib/validation/tenant-lease";

function toValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

function invalid(formData: FormData, error: z.ZodError): FormState {
  return {
    error: "Please fix the highlighted fields.",
    fieldErrors: z.flattenError(error).fieldErrors,
    values: toValues(formData),
  };
}

function isDuplicate(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

const DUPLICATE_UNIT = {
  error: "Please fix the highlighted fields.",
  fieldErrors: { unitNumber: ["That unit number already exists in this property."] },
};

function refresh(propertyId?: string) {
  revalidatePath("/manager");
  revalidatePath("/manager/properties");
  if (propertyId) revalidatePath(`/manager/properties/${propertyId}`);
}

// ---------- Properties ----------

export async function createProperty(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const parsed = propertySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(formData, parsed.error);

  const by = { create: { userId: mine.userId } };
  // A manager limited to certain properties also gets the ones they add
  const data = { ...parsed.data, companyId: mine.companyId, ...(mine.limited && { access: by }) };
  const property = await prisma.property.create({ data: { ...data, creator: by } }).catch((error) => {
    // Before the migration has run there is nowhere to note who created it
    if (!tablesMissing(error)) throw error;
    return prisma.property.create({ data });
  });
  refresh();
  redirect(`/manager/properties/${property.id}`);
}

export async function updateProperty(
  id: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const parsed = propertySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(formData, parsed.error);

  const exists = await prisma.property.findUnique({ where: { ...mine.property, id }, select: { id: true } });
  if (!exists) return { error: "Property not found." };

  await prisma.property.update({ where: { id }, data: parsed.data });
  refresh(id);
  return { ok: true };
}

export async function deleteProperty(id: string, _prev: FormState): Promise<FormState> {
  const mine = await requireManagerFilters();

  const exists = await prisma.property.findUnique({ where: { ...mine.property, id }, select: { id: true } });
  if (!exists) return { error: "Property not found." };

  // Units with leases or maintenance history must be kept for the records
  const withHistory = await prisma.unit.count({
    where: {
      propertyId: id,
      OR: [{ leases: { some: {} } }, { requests: { some: {} } }],
    },
  });
  if (withHistory > 0) {
    return {
      error: `${withHistory} unit(s) have lease or maintenance history, so this property can't be deleted.`,
    };
  }

  // Remaining units have no history and are removed with the property
  await prisma.property.delete({ where: { id } });
  refresh();
  redirect("/manager/properties");
}

export async function sharePropertyWithManager(
  id: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const parsed = managerSchema.pick({ email: true }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(formData, parsed.error);

  const { email } = parsed.data;
  const result = await shareProperty({ actorId: mine.userId, propertyId: String(id), email });
  if (result === "not_found") return { error: "Property not found." };
  if (result !== "ok") {
    const text =
      result === "already"
        ? "This manager already has this property."
        : "No active manager in your company uses this email. Ask an admin to add them first.";
    return { error: "Please fix the highlighted fields.", fieldErrors: { email: [text] }, values: toValues(formData) };
  }

  refresh(id);
  return { ok: true, message: `Shared with ${email}. They can see it now.` };
}

const removeMessages: Record<Exclude<RemoveResult, "ok">, string> = {
  not_found: "Property not found.",
  not_creator: "Only the manager who created this property can remove managers.",
  self: "You can't remove yourself.",
  has_all: "This manager has all properties. Ask an admin to change that.",
  not_shared: "This manager no longer has this property. Reload the page.",
};

export async function removeManagerFromProperty(id: string, managerId: string, _prev: FormState): Promise<FormState> {
  const mine = await requireManagerFilters();
  const result = await removeManager({ actorId: mine.userId, propertyId: String(id), managerId: String(managerId) });
  if (result !== "ok") return { error: removeMessages[result] };

  refresh(id);
  return { ok: true };
}

// ---------- Units ----------

export async function createUnit(
  propertyId: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const parsed = unitSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(formData, parsed.error);

  const property = await prisma.property.findUnique({
    where: { ...mine.property, id: propertyId },
    select: { id: true },
  });
  if (!property) return { error: "Property not found." };

  try {
    await prisma.unit.create({ data: { ...parsed.data, propertyId } });
  } catch (e) {
    if (isDuplicate(e)) return { ...DUPLICATE_UNIT, values: toValues(formData) };
    throw e;
  }

  refresh(propertyId);
  return { ok: true };
}

export async function updateUnit(
  unitId: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const parsed = unitSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(formData, parsed.error);

  const unit = await prisma.unit.findUnique({
    where: { ...mine.unit, id: unitId },
    select: { propertyId: true },
  });
  if (!unit) return { error: "Unit not found." };

  try {
    await prisma.unit.update({ where: { id: unitId }, data: parsed.data });
  } catch (e) {
    if (isDuplicate(e)) return { ...DUPLICATE_UNIT, values: toValues(formData) };
    throw e;
  }

  refresh(unit.propertyId);
  redirect(`/manager/properties/${unit.propertyId}`);
}

export async function deleteUnit(
  propertyId: string,
  unitId: string,
  _prev: FormState
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const unit = await prisma.unit.findFirst({
    where: { ...mine.unit, id: unitId, propertyId },
    include: { _count: { select: { leases: true, requests: true } } },
  });
  if (!unit) return { error: "Unit not found." };

  if (unit._count.leases > 0 || unit._count.requests > 0) {
    return {
      error: "This unit has lease or maintenance history, so it can't be deleted.",
    };
  }

  await prisma.unit.delete({ where: { id: unitId } });
  refresh(propertyId);
  redirect(`/manager/properties/${propertyId}`);
}
