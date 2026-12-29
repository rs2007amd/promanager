"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireManager, requireManagerFilters } from "@/lib/authz";
import { addContractor, changeContractor, contractorSchema, removeContractor } from "@/lib/contractors";
import type { FormState } from "@/lib/form-state";
import { prisma } from "@/lib/prisma";

// All of these work in a read-only company, like everything about repairs

const NOT_FOUND = { error: "Contractor not found." };

function read(formData: FormData) {
  const values = Object.fromEntries([...formData].filter((e): e is [string, string] => typeof e[1] === "string"));
  const parsed = contractorSchema.safeParse(values);
  if (parsed.success) return { data: parsed.data };
  return { invalid: { error: "Please fix the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors, values } };
}

async function who() {
  const mine = await requireManagerFilters();
  const { user } = await requireManager();
  return { mine, actor: { id: user.id, name: user.name ?? "A manager" } };
}

// From a maintenance request, it goes back there with the new one chosen
export async function createContractor(requestId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const { mine, actor } = await who();
  const { data, invalid } = read(formData);
  if (invalid) return invalid;
  const id = await addContractor(mine.companyId, actor, data);
  revalidatePath("/manager/contractors");
  const request = requestId ? await prisma.maintenanceRequest.findFirst({ where: { AND: [mine.request, { id: requestId }] }, select: { id: true } }) : null;
  redirect(request ? `/manager/maintenance/${request.id}?contractor=${id}` : "/manager/contractors");
}

export async function updateContractor(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { mine, actor } = await who();
  const { data, invalid } = read(formData);
  if (invalid) return invalid;
  const result = await changeContractor(mine.companyId, actor, String(id), data);
  if (!result) return NOT_FOUND;
  revalidatePath("/manager/contractors", "layout");
  return { ok: true, message: result.linksEnded > 0 ? "Saved. Links sent to the old email address no longer work, so use Send link again on their open jobs." : "Saved." };
}

export async function deleteContractor(id: string, _prev: FormState): Promise<FormState> {
  const { mine, actor } = await who();
  const result = await removeContractor(mine.companyId, actor, String(id));
  if (result === "not_found") return NOT_FOUND;
  if (result === "busy") return { error: "They still have open jobs. Complete those or assign someone else first." };
  revalidatePath("/manager/contractors", "layout");
  redirect("/manager/contractors");
}
