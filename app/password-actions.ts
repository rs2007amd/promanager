"use server";

import { revalidatePath } from "next/cache";
import { requireSignedIn } from "@/lib/authz";
import { changePassword, setFirstPassword } from "@/lib/change-password";
import type { FormState } from "@/lib/form-state";

// For everyone. A half-finished sign-in can't use it.
export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireSignedIn();

  const read = (name: string) => String(formData.get(name) ?? "");
  const input = { userId: session.user.id, signedInAt: session.user.signedInAt, next: read("next"), confirm: read("confirm") };
  // Without the field, the page saw no password. That is checked again there.
  const first = !formData.has("current");
  const problem = first ? await setFirstPassword(input) : await changePassword({ ...input, current: read("current") });
  if (!problem) {
    // The form asks for the current password from now on
    if (first) revalidatePath("/", "layout");
    return { ok: true, message: `Password ${first ? "set" : "changed"}. Your other devices were signed out.` };
  }
  return problem.field ? { fieldErrors: { [problem.field]: [problem.error] } } : { error: problem.error };
}
