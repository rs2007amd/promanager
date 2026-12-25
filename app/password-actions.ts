"use server";

import { auth } from "@/auth";
import { changePassword } from "@/lib/change-password";
import type { FormState } from "@/lib/form-state";

// For everyone. A half-finished sign-in can't use it.
export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await auth();
  if (!session || session.user.role === "TWO_STEP_PENDING") throw new Error("Forbidden");

  const read = (name: string) => String(formData.get(name) ?? "");
  const problem = await changePassword({
    userId: session.user.id,
    signedInAt: session.user.signedInAt,
    current: read("current"),
    next: read("next"),
    confirm: read("confirm"),
  });
  if (!problem) return { ok: true, message: "Password changed. Your other devices were signed out." };
  return problem.field ? { fieldErrors: { [problem.field]: [problem.error] } } : { error: problem.error };
}
