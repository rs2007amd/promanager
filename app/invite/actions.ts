"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import type { FormState } from "@/lib/form-state";
import { acceptInvitation, getInvitation } from "@/lib/team";
import { managerSchema } from "@/lib/validation/tenant-lease";

export async function joinCompany(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = formData.get("token");
  const values = { name: String(formData.get("name") ?? "") };
  const expired = { error: "This invitation has expired, was cancelled or was already used. Ask for a new one.", values };

  const invitation = await getInvitation(token);
  if (!invitation) return expired;
  // Someone who comes back has a name already
  const name = invitation.returning ? "" : managerSchema.shape.name.safeParse(values.name);
  if (name && !name.success) return { error: "Please fix the highlighted fields.", fieldErrors: { name: [name.error.issues[0].message] }, values };

  const result = await acceptInvitation({ token, name: name ? name.data : "" });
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
