"use server";

import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { AuthError, CredentialsSignin } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { confirmOptions, deviceName, newPasskeyOptions, setUpWithPasskey } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { tablesMissing } from "@/lib/property-access";
import { pathForRole, safeRedirectPath } from "@/lib/safe-redirect";
import { TWO_STEP_LIMIT, finishSetup, openSetup, type SetupResult } from "@/lib/two-step";

export type SetupState = { error?: string; recoveryCodes?: string[] };

const OUT_OF_DATE = "This setup page is out of date. Reload it to continue.";

// Setting up is done halfway through signing in, or by a tenant who is signed
// in already. Theirs is the one session that stays afterwards.
async function getSetupUser() {
  const user = (await auth())?.user;
  if (!user) redirect("/login");
  return {
    id: user.id,
    email: user.email ?? "",
    signedInAt: user.role === "TWO_STEP_PENDING" ? undefined : user.signedInAt,
  };
}

function toState(result: SetupResult, invalid: string): SetupState {
  if (result.ok) return { recoveryCodes: result.recoveryCodes };
  return { error: result.reason === "invalid" ? invalid : OUT_OF_DATE };
}

export async function setUpApp(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const user = await getSetupUser();
  return toState(
    await finishSetup(user.id, formData.get("setup"), formData.get("code"), user.signedInAt),
    "That code isn't right. Check that your phone's clock is set automatically, then try the newest code."
  );
}

// `setup` is the sealed value from the page. For a tenant it proves that they
// just entered their password.
export async function startDeviceSetup(
  setup: string
): Promise<{ error: string } | { options: PublicKeyCredentialCreationOptionsJSON }> {
  const user = await getSetupUser();
  if (!openSetup(user.id, setup)) return { error: OUT_OF_DATE };
  try {
    return { options: await newPasskeyOptions(user, "SETUP") };
  } catch (error) {
    if (!tablesMissing(error)) throw error;
    return { error: "The site is still being updated. Try again in a few minutes, or use an authenticator app." };
  }
}

export async function finishDeviceSetup(passkey: string): Promise<SetupState> {
  const user = await getSetupUser();
  const name = deviceName((await headers()).get("user-agent"));
  return toState(
    await setUpWithPasskey(user.id, passkey, name, user.signedInAt),
    "That didn't work or took too long. Please try again."
  );
}

// What the device has to sign, for signing in and for confirming a change later
export async function getConfirmOptions(): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const session = await auth();
  return session ? confirmOptions(session.user.id) : null;
}

// Second step of signing in
export async function verifyTwoStep(_prev: string | undefined, formData: FormData): Promise<string | undefined> {
  const session = await auth();
  if (session?.user.role !== "TWO_STEP_PENDING") redirect("/login");

  const passkey = formData.get("passkey");
  try {
    await signIn("two-step", { ...(passkey ? { passkey } : { code: formData.get("code") ?? "" }), redirect: false });
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      if (error.code === "rate_limited") return `Too many wrong codes. Please try again in ${TWO_STEP_LIMIT.windowMinutes} minutes.`;
      return passkey
        ? "That didn't work. Please try again."
        : "That code isn't right or was already used. Try the newest one.";
    }
    if (error instanceof AuthError) return "Something went wrong. Please try again.";
    throw error;
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true } });
  redirect(pathForRole(safeRedirectPath(formData.get("callbackUrl")), user?.role));
}
