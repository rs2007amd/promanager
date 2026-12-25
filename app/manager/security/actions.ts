"use server";

import { revalidatePath } from "next/cache";
import { signOut } from "@/auth";
import { requireTwoStepUser } from "@/lib/authz";
import { TWO_STEP_LIMIT, checkTwoStepCode, removeTwoStep, replaceRecoveryCodes } from "@/lib/two-step";

export type SecurityState = { error?: string; recoveryCodes?: string[] };

// Asks for a fresh code, so someone at an unlocked computer can't do these
async function confirmCode(userId: string, formData: FormData): Promise<string | undefined> {
  const result = await checkTwoStepCode(userId, formData.get("code"));
  if (result === "ok") return undefined;
  return result === "rate_limited"
    ? `Too many wrong codes. Please try again in ${TWO_STEP_LIMIT.windowMinutes} minutes.`
    : "That code isn't right or was already used. Try the newest one.";
}

export async function makeRecoveryCodes(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireTwoStepUser();
  const error = await confirmCode(user.id, formData);
  if (error) return { error };
  const recoveryCodes = await replaceRecoveryCodes(user.id);
  revalidatePath("/manager/security");
  revalidatePath("/admin/security");
  return { recoveryCodes };
}

export async function changePhone(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireTwoStepUser();
  const error = await confirmCode(user.id, formData);
  if (error) return { error };
  await removeTwoStep(user.id);
  await signOut({ redirectTo: "/login" });
  return {};
}
