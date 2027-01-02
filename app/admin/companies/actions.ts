"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/authz";
import { addCompany, changeCompany, setCompanyDisabled, type CompanyResult } from "@/lib/companies";
import { getCompanyPlace } from "@/lib/company-place";
import { startOfDayAt, todayAt } from "@/lib/time-zone";
import { setTrialEnd, type TrialResult } from "@/lib/plans";
import type { FormState } from "@/lib/form-state";

const nameSchema = z.string().trim().min(2, "At least 2 characters").max(100, "Too long");

const messages: Record<Exclude<CompanyResult, "ok">, string> = {
  not_found: "Company not found.",
  taken: "Another company already has this name.",
  bad_owner: "Choose an admin or an active manager of this company.",
  not_admin: "Your account can't do this any more.",
  unchanged: "Someone already changed this company. Reload the page.",
  not_ready: "The site is still being updated. Try again in a few minutes.",
};

export async function createCompany(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const values = { name: String(formData.get("name") ?? "") };
  const refuse = (text: string): FormState => ({ error: "Please fix the highlighted fields.", fieldErrors: { name: [text] }, values });

  const name = nameSchema.safeParse(values.name);
  if (!name.success) return refuse(name.error.issues[0].message);
  const result = await addCompany(user.id, name.data);
  if (result === "taken") return refuse(messages.taken);
  if (result !== "ok") return { error: messages[result], values };

  revalidatePath("/admin", "layout");
  return { ok: true, message: `${name.data} added. Next, add its first manager on the Accounts page.` };
}

export async function updateCompany(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const name = nameSchema.safeParse(formData.get("name"));
  if (!name.success) return { error: `Name: ${name.error.issues[0].message}.` };

  const result = await changeCompany({
    actorId: user.id,
    id: String(id),
    name: name.data,
    ownerId: String(formData.get("ownerId") ?? "") || null,
  });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}

const trialMessages: Record<Exclude<TrialResult, "ok">, string> = {
  not_admin: messages.not_admin,
  not_found: "This company has no plan yet. Try again in a few minutes.",
  internal: "This company is internal, so it has no trial.",
  subscribed: "This company has subscribed, so it has no trial to change.",
};

export async function changeTrial(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const day = z.iso.date().safeParse(formData.get("trialEndsAt"));
  if (!day.success) return { error: "Choose a date." };
  const place = await getCompanyPlace(String(id));
  const chosen = new Date(`${day.data}T00:00:00Z`);
  const days = (chosen.getTime() - todayAt(place).getTime()) / 86_400_000;
  if (days < 0 || days > 366) return { error: "Choose a date from today up to a year from now." };

  const result = await setTrialEnd({ actorId: user.id, companyId: String(id), trialEndsAt: startOfDayAt(chosen, place) });
  if (result !== "ok") return { error: trialMessages[result] };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

export async function changeCompanyStatus(
  id: string,
  disabled: boolean,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const { user } = await requireAdmin();
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length > 200) return { error: "Keep the reason under 200 characters." };

  const result = await setCompanyDisabled({ actorId: user.id, id: String(id), disabled: disabled === true, reason });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}
