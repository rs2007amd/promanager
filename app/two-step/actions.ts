"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { pathForRole, safeRedirectPath } from "@/lib/safe-redirect";
import { TWO_STEP_LIMIT, finishSetup } from "@/lib/two-step";

export type SetupState = { error?: string; recoveryCodes?: string[] };

export async function setUpTwoStep(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const session = await auth();
  if (session?.user.role !== "TWO_STEP_PENDING") redirect("/login");

  const result = await finishSetup(session.user.id, formData.get("setup"), formData.get("code"));
  if (result.ok) return { recoveryCodes: result.recoveryCodes };
  if (result.reason === "invalid") {
    return { error: "That code isn't right. Check that your phone's clock is set automatically, then try the newest code." };
  }
  return { error: "This setup page is out of date. Reload it to continue." };
}

// Second step of an admin's or manager's sign-in
export async function verifyTwoStep(_prev: string | undefined, formData: FormData): Promise<string | undefined> {
  const session = await auth();
  if (session?.user.role !== "TWO_STEP_PENDING") redirect("/login");

  try {
    await signIn("two-step", { code: formData.get("code") ?? "", redirect: false });
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      return error.code === "rate_limited"
        ? `Too many wrong codes. Please try again in ${TWO_STEP_LIMIT.windowMinutes} minutes.`
        : "That code isn't right or was already used. Try the newest one.";
    }
    if (error instanceof AuthError) return "Something went wrong. Please try again.";
    throw error;
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true } });
  redirect(pathForRole(safeRedirectPath(formData.get("callbackUrl")), user?.role));
}
