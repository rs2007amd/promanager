"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { checkNewPassword } from "@/lib/change-password";
import type { FormState } from "@/lib/form-state";
import { acceptInvitation, getInvitation } from "@/lib/team";
import { managerSchema } from "@/lib/validation/tenant-lease";

export async function joinCompany(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = formData.get("token");
  const values = { name: String(formData.get("name") ?? "") };
  const expired = { error: "This invitation has expired, was cancelled or was already used. Ask for a new one.", values };

  const invitation = await getInvitation(token);
  if (!invitation) return expired;
  let person: { name: string; password: string | null } = { name: "", password: null };
  // Someone who comes back has a name and password already
  if (!invitation.returning) {
    const password = String(formData.get("next") ?? "");
    const name = managerSchema.shape.name.safeParse(values.name);
    const problem = checkNewPassword(null, password, String(formData.get("confirm") ?? ""));
    if (!name.success || problem) {
      const fieldErrors = {
        ...(!name.success && { name: [name.error.issues[0].message] }),
        ...(problem?.field && { [problem.field]: [problem.error] }),
      };
      return { error: "Please fix the highlighted fields.", fieldErrors, values };
    }
    person = { name: name.data, password };
  }

  const result = await acceptInvitation({ token, ...person });
  if (!result.ok) {
    if (result.reason === "expired") return expired;
    return { error: "This email address already has a PropManager account. Ask to be invited at another address.", values };
  }

  try {
    await signIn("email-link", { token: result.loginToken, redirect: false });
  } catch (error) {
    // They have joined, so the usual way in works from here
    if (error instanceof AuthError) return { error: `You joined ${invitation.company}. Go to the sign-in page and choose "Email link".`, values };
    throw error;
  }
  redirect("/two-step");
}
