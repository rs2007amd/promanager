"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createManager, resetTwoStep, setAccountDisabled, type ChangeResult, type ResetTwoStepResult } from "@/lib/accounts";
import { requireAdmin } from "@/lib/authz";
import { isCompanyDisabled } from "@/lib/company-status";
import type { FormState } from "@/lib/form-state";
import { prisma } from "@/lib/prisma";
import { setManagerProperties, tablesMissing, type AccessResult } from "@/lib/property-access";
import { managerSchema } from "@/lib/validation/tenant-lease";

const messages: Record<Exclude<ChangeResult, "ok">, string> = {
  self: "You can't disable your own account. Ask another admin.",
  not_found: "Account not found.",
  not_admin: "Your account can't do this any more.",
  unchanged: "Someone already changed this account. Reload the page.",
};

const accessMessages: Record<Exclude<AccessResult, "ok">, string> = {
  not_found: "Manager not found.",
  not_admin: messages.not_admin,
  unchanged: "Nothing to change: they already have this access.",
  not_ready: "The site is still being updated. Try again in a few minutes.",
};

const resetMessages: Record<Exclude<ResetTwoStepResult, "ok">, string> = {
  not_found: messages.not_found,
  not_admin: messages.not_admin,
  not_set_up: "They haven't set up two-step login. Reload the page.",
  not_ready: accessMessages.not_ready,
};

const readReason = (formData: FormData, name = "reason") => String(formData.get(name) ?? "").trim();
const REASON_TOO_LONG = "Keep the reason under 200 characters.";

// The chosen property ids, null for every property, or undefined if the form
// says neither. Never guess here: guessing "all" would show too much.
function readAccess(formData: FormData): string[] | null | undefined {
  const access = formData.get("access");
  if (access === "all") return null;
  if (access === "selected") return formData.getAll("propertyId").map(String);
  return undefined;
}

export async function addManager(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const values = { name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") };
  const refuse = (fieldErrors: FormState["fieldErrors"]): FormState => ({
    error: "Please fix the highlighted fields.",
    fieldErrors,
    values,
  });

  const parsed = managerSchema.safeParse(values);
  if (!parsed.success) return refuse(z.flattenError(parsed.error).fieldErrors);

  const company = await prisma.company.findUnique({
    where: { id: String(formData.get("companyId") ?? "") },
    select: { id: true, name: true },
  });
  if (!company) return refuse({ companyId: ["Choose a company"] });
  if (await isCompanyDisabled(company.id)) return refuse({ companyId: ["This company is disabled. Enable it first."] });

  const propertyIds = readAccess(formData);
  if (propertyIds === undefined) return { error: "Choose which properties they can work with.", values };

  // The database has the current email; the session's could be out of date
  const actor = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
  let password: string | null;
  try {
    password = await createManager({ ...parsed.data, companyId: company.id, actorEmail: actor.email, propertyIds });
  } catch (error) {
    if (tablesMissing(error)) return { error: accessMessages.not_ready, values };
    throw error;
  }
  if (!password) return refuse({ email: ["An account with this email already exists."] });

  revalidatePath("/admin", "layout");
  return {
    ok: true,
    message: `Manager added to ${company.name}: ${parsed.data.email}. Temporary password: ${password}  Copy it now and share it with them privately. It is shown only once.`,
  };
}

export async function changeProperties(managerId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const selected = readAccess(formData);
  if (selected === undefined) return { error: "Choose which properties they can work with." };

  const shown = formData.getAll("shown").map(String);
  const result = await setManagerProperties({ actorId: user.id, managerId: String(managerId), selected, shown });
  if (result !== "ok") return { error: accessMessages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function changeAccount(
  userId: string,
  disabled: boolean,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const { user } = await requireAdmin();
  const reason = readReason(formData);
  if (reason.length > 200) return { error: REASON_TOO_LONG };

  const result = await setAccountDisabled({ actorId: user.id, userId: String(userId), disabled: disabled === true, reason });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function resetAccountTwoStep(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const reason = readReason(formData, "resetReason");
  if (reason.length > 200) return { error: REASON_TOO_LONG };

  const result = await resetTwoStep({ actorId: user.id, userId: String(userId), reason });
  if (result !== "ok") return { error: resetMessages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}
