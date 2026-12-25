"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createManager, setAccountDisabled, type ChangeResult } from "@/lib/accounts";
import { requireAdmin } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";
import { prisma } from "@/lib/prisma";
import { managerSchema } from "@/lib/validation/tenant-lease";

const messages: Record<Exclude<ChangeResult, "ok">, string> = {
  self: "You can't disable your own account. Ask another admin.",
  not_found: "Account not found.",
  not_admin: "Your account can't do this any more.",
  unchanged: "Someone already changed this account. Reload the page.",
};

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

  // The database has the current email; the session's could be out of date
  const actor = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
  const password = await createManager({ ...parsed.data, actorEmail: actor.email });
  if (!password) return refuse({ email: ["An account with this email already exists."] });

  revalidatePath("/admin", "layout");
  return {
    ok: true,
    message: `Manager added: ${parsed.data.email}. Temporary password: ${password}  Copy it now and share it with them privately. It is shown only once.`,
  };
}

export async function changeAccount(
  userId: string,
  disabled: boolean,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const { user } = await requireAdmin();
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length > 200) return { error: "Keep the reason under 200 characters." };

  const result = await setAccountDisabled({ actorId: user.id, userId: String(userId), disabled: disabled === true, reason });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}
