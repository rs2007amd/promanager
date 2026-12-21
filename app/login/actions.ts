"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { pathForRole, safeRedirectPath } from "@/lib/safe-redirect";

export async function authenticate(
  _prev: string | undefined,
  formData: FormData
): Promise<string | undefined> {
  const email = String(formData.get("email") ?? "");

  try {
    // Sets the session cookie; wrong credentials throw CredentialsSignin
    await signIn("credentials", {
      email,
      password: formData.get("password"),
      redirect: false,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return error.type === "CredentialsSignin"
        ? "Invalid email or password."
        : "Something went wrong. Please try again.";
    }
    throw error;
  }

  // Back to the page they were trying to open, if it's on this site and
  // belongs to their role; otherwise "/" sends them to their own home.
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  redirect(pathForRole(safeRedirectPath(formData.get("callbackUrl")), user?.role));
}
