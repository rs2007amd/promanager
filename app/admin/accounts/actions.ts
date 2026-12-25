"use server";

import { revalidatePath } from "next/cache";
import { setAccountDisabled, type ChangeResult } from "@/lib/accounts";
import { requireAdmin } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";

const messages: Record<Exclude<ChangeResult, "ok">, string> = {
  self: "You can't disable your own account. Ask another admin.",
  not_found: "Account not found.",
  not_admin: "Your account can't do this any more.",
  unchanged: "Someone already changed this account. Reload the page.",
};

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
