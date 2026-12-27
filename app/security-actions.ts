"use server";

import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { signOut } from "@/auth";
import { requireSignedIn } from "@/lib/authz";
import { checkCurrentPassword } from "@/lib/change-password";
import { addPasskey, checkPasskey, deviceName, newPasskeyOptions, removePasskey } from "@/lib/passkeys";
import { tablesMissing } from "@/lib/property-access";
import {
  TWO_STEP_LIMIT,
  addApp,
  checkTwoStepCode,
  hasTwoStep,
  newSetupInfo,
  removeApp,
  removeTwoStep,
  replaceRecoveryCodes,
  type SetupInfo,
} from "@/lib/two-step";

// Managing your own two-step login, for every role

export type SecurityState = { error?: string; ok?: boolean; recoveryCodes?: string[] };

const NOT_READY = "The site is still being updated. Try again in a few minutes.";

// Asks again who they are, so someone at an unlocked computer can't do these
async function confirm(userId: string, formData: FormData): Promise<string | undefined> {
  const passkey = formData.get("passkey");
  if (passkey) return (await checkPasskey(userId, passkey)) ? undefined : "That didn't work. Please try again.";
  const result = await checkTwoStepCode(userId, formData.get("code"));
  if (result === "ok") return undefined;
  return result === "rate_limited"
    ? `Too many wrong codes. Please try again in ${TWO_STEP_LIMIT.windowMinutes} minutes.`
    : "That code isn't right or was already used. Try the newest one.";
}

function refresh() {
  for (const area of ["admin", "manager", "tenant"]) revalidatePath(`/${area}/security`);
}

export async function makeRecoveryCodes(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  const recoveryCodes = await replaceRecoveryCodes(user.id);
  refresh();
  return { recoveryCodes };
}

export type AddDeviceState = { error?: string; options?: PublicKeyCredentialCreationOptionsJSON };

// The options are only given after confirming, and a device can't be added without them
export async function startAddDevice(_prev: AddDeviceState, formData: FormData): Promise<AddDeviceState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  try {
    return { options: await newPasskeyOptions({ id: user.id, email: user.email ?? "" }, "ADD") };
  } catch (error) {
    if (tablesMissing(error)) return { error: NOT_READY };
    throw error;
  }
}

export async function finishAddDevice(passkey: string): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const result = await addPasskey(user.id, passkey, deviceName((await headers()).get("user-agent")));
  if (result === "exists") return { error: "This device is already added." };
  if (result === "invalid") return { error: "That didn't work or took too long. Please start again." };
  refresh();
  return { ok: true };
}

export async function removeDevice(id: string, _prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  const result = await removePasskey(user.id, String(id));
  if (result === "last") return { error: "This is your only way to confirm it's you. Add another device first." };
  refresh();
  return result === "ok" ? { ok: true } : { error: "This device was already removed." };
}

export type BeginState = { error?: string; setup?: SetupInfo };

// The QR code is only given after confirming, and an app can't be added without it
export async function startAddApp(_prev: BeginState, formData: FormData): Promise<BeginState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  return { setup: newSetupInfo(user.id, user.email ?? "", "add-app") };
}

export async function finishAddApp(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const result = await addApp(user.id, formData.get("setup"), formData.get("code"));
  if (result === "invalid") {
    return { error: "That code isn't right. Check that your phone's clock is set automatically, then try the newest code." };
  }
  if (result === "expired") return { error: "This took too long. Cancel and start again." };
  if (result === "exists") return { error: "You already have an app connected. Reload the page." };
  refresh();
  return { ok: true };
}

export async function disconnectApp(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  if ((await removeApp(user.id)) === "last") return { error: "This is your only way to confirm it's you. Add a device first." };
  refresh();
  return { ok: true };
}

// For admins and managers this means choosing again at the next sign-in, which
// is why they are signed out. For tenants it turns two-step login off.
export async function removeEverything(_prev: SecurityState, formData: FormData): Promise<SecurityState> {
  const { user } = await requireSignedIn();
  const error = await confirm(user.id, formData);
  if (error) return { error };
  await removeTwoStep(user.id);
  if (user.role !== "TENANT") await signOut({ redirectTo: "/login" });
  refresh();
  return { ok: true };
}

// For tenants, who can turn it on while signed in. Asks for the password, so
// nobody else can lock them out of their account.
export async function beginSetup(_prev: BeginState, formData: FormData): Promise<BeginState> {
  const { user } = await requireSignedIn();
  if (await hasTwoStep(user.id)) return { error: "Two-step login is already on. Reload the page." };
  const problem = await checkCurrentPassword(user.id, String(formData.get("password") ?? ""));
  if (problem) return { error: problem.error };
  return { setup: newSetupInfo(user.id, user.email ?? "") };
}
