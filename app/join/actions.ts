"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn } from "@/auth";
import { checkNewPassword } from "@/lib/change-password";
import type { FormState } from "@/lib/form-state";
import { acceptTenantInvitation } from "@/lib/tenant-invites";
import { tenantSchema } from "@/lib/validation/tenant-lease";

export async function joinAsTenant(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = (name: string) => String(formData.get(name) ?? "");
  const values = { name: read("name"), phone: read("phone") };
  const person = tenantSchema.omit({ email: true }).safeParse(values);
  const problem = checkNewPassword(null, read("next"), read("confirm"));
  if (!person.success || problem) {
    const fieldErrors = {
      ...(!person.success && z.flattenError(person.error).fieldErrors),
      ...(problem?.field && { [problem.field]: [problem.error] }),
    };
    return { error: "Please fix the highlighted fields.", fieldErrors, values };
  }

  const result = await acceptTenantInvitation({ token: formData.get("token"), ...person.data, password: read("next") });
  if (!result.ok) {
    const error =
      result.reason === "expired"
        ? "This invitation has expired, was cancelled or was already used. Ask for a new one."
        : "This email address already has a PropManager account. Ask to be invited at another address.";
    return { error, values };
  }

  try {
    await signIn("email-link", { token: result.loginToken, redirect: false });
  } catch (error) {
    // The account is ready, so the usual way in works from here
    if (error instanceof AuthError) return { error: "Your account is ready. Go to the sign-in page to sign in.", values };
    throw error;
  }
  redirect("/join/two-step");
}
