"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";
import { setPropertyCreator, type CreatorResult } from "@/lib/property-access";

const messages: Record<Exclude<CreatorResult, "ok">, string> = {
  not_found: "Property not found.",
  not_admin: "Your account can't do this any more.",
  no_manager: "Choose an active manager.",
  unchanged: "Nothing to change.",
  not_ready: "The site is still being updated. Try again in a few minutes.",
};

export async function changeCreator(propertyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireAdmin();
  const managerId = formData.get("managerId");
  if (typeof managerId !== "string") return { error: messages.no_manager };

  const result = await setPropertyCreator({ actorId: user.id, propertyId: String(propertyId), managerId: managerId || null });
  if (result !== "ok") return { error: messages[result] };

  revalidatePath("/admin", "layout");
  return { ok: true };
}
