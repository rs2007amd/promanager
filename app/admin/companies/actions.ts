"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/authz";
import { addCompany, changeCompany, type CompanyResult } from "@/lib/companies";
import type { FormState } from "@/lib/form-state";

const nameSchema = z.string().trim().min(2, "At least 2 characters").max(100, "Too long");

const messages: Record<Exclude<CompanyResult, "ok">, string> = {
  not_found: "Company not found.",
  taken: "Another company already has this name.",
  bad_owner: "Choose an admin or an active manager of this company.",
};

export async function createCompany(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const values = { name: String(formData.get("name") ?? "") };
  const refuse = (text: string): FormState => ({ error: "Please fix the highlighted fields.", fieldErrors: { name: [text] }, values });

  const name = nameSchema.safeParse(values.name);
  if (!name.success) return refuse(name.error.issues[0].message);
  const result = await addCompany(name.data);
  if (result !== "ok") return refuse(messages[result]);

  revalidatePath("/admin", "layout");
  return { ok: true, message: `${name.data} added. Next, add its first manager on the Accounts page.` };
}

export async function updateCompany(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const name = nameSchema.safeParse(formData.get("name"));
  if (!name.success) return { error: `Name: ${name.error.issues[0].message}.` };

  const result = await changeCompany({ id: String(id), name: name.data, ownerId: String(formData.get("ownerId") ?? "") || null });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}
