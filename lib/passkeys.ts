import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { Prisma, type PasskeyPurpose } from "./generated/prisma/client";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";
import { turnOn, type SetupResult } from "./two-step";

// Passkeys: confirming a sign-in with a device's fingerprint, face or PIN.
// Always after the password or emailed link, never instead of it.

const CHALLENGE_MINUTES = 10;

// The kinds of key a device may make: ES256, then RS256. Every device can do
// one of them. The library would ask for ES384 first, and Windows Hello makes
// such a key but can't sign with it on some computers (TPM error 0x80280095).
const KEY_TYPES = [-7, -257];

// Passkeys belong to one web address. The browser won't use them on another
// one, which is what makes them useless to a fake site.
function site() {
  const { hostname, origin } = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
  return { rpID: hostname, origin };
}

async function saveChallenge(userId: string, purpose: PasskeyPurpose, challenge: string) {
  await prisma.passkeyChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const expiresAt = new Date(Date.now() + CHALLENGE_MINUTES * 60_000);
  await prisma.passkeyChallenge.create({ data: { challenge, userId, purpose, expiresAt } });
}

// True once, for a challenge made for this person and purpose
const spendChallenge = (userId: string, purpose: PasskeyPurpose) => async (challenge: string) => {
  const spent = await prisma.passkeyChallenge.deleteMany({
    where: { challenge, userId, purpose, expiresAt: { gt: new Date() } },
  });
  return spent.count === 1;
};

const stored = (p: { id: string; transports: string[] }) => ({
  id: p.id,
  transports: p.transports as AuthenticatorTransport[],
});

// The answer comes from the browser, so it can be anything. The library throws
// on whatever isn't right; only our own database problems are passed on.
async function verified<T>(raw: unknown, check: (response: never) => Promise<T | null>): Promise<T | null> {
  if (typeof raw !== "string" || raw.length > 20_000) return null;
  try {
    const response = JSON.parse(raw);
    return response && typeof response === "object" ? await check(response as never) : null;
  } catch (error) {
    if (error instanceof Error && error.name.startsWith("PrismaClient")) throw error;
    // Quoted, because parts of it can come from the browser
    console.warn("Passkey refused:", JSON.stringify(String(error)).slice(0, 300));
    return null;
  }
}

export type PasskeyInfo = { id: string; name: string; createdAt: Date; lastUsedAt: Date | null };

export async function listPasskeys(userId: string): Promise<PasskeyInfo[]> {
  try {
    return await prisma.passkey.findMany({
      where: { userId },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: "asc" },
    });
  } catch (error) {
    // The app can go live a few minutes before the migration
    if (tablesMissing(error)) return [];
    throw error;
  }
}

// Which ways of confirming someone has, besides recovery codes
export async function getMethods(userId: string): Promise<{ passkey: boolean; app: boolean }> {
  const [passkeys, row] = await Promise.all([
    listPasskeys(userId),
    prisma.twoStep.findUnique({ where: { userId }, select: { secret: true } }),
  ]);
  return { passkey: passkeys.length > 0, app: !!row?.secret };
}

// SETUP is for turning two-step login on, ADD for another device after
// confirming who they are. The purpose is checked again when saving.
export async function newPasskeyOptions(
  user: { id: string; email: string },
  purpose: "SETUP" | "ADD"
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const passkeys = await prisma.passkey.findMany({ where: { userId: user.id }, select: { id: true, transports: true } });
  const options = await generateRegistrationOptions({
    rpName: "PropManager",
    rpID: site().rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.email,
    attestationType: "none",
    excludeCredentials: passkeys.map(stored),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    supportedAlgorithmIDs: KEY_TYPES,
  });
  await saveChallenge(user.id, purpose, options.challenge);
  return options;
}

async function readNewPasskey(userId: string, purpose: "SETUP" | "ADD", raw: unknown, name: string) {
  const { rpID, origin } = site();
  return verified(raw, async (response) => {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: spendChallenge(userId, purpose),
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: KEY_TYPES,
    });
    if (!result.verified) return null;
    const { id, publicKey, counter, transports = [] } = result.registrationInfo.credential;
    return { id, publicKey, counter: BigInt(counter), transports, name };
  });
}

export async function setUpWithPasskey(
  userId: string,
  raw: unknown,
  name: string,
  signedInAt?: number
): Promise<SetupResult> {
  const passkey = await readNewPasskey(userId, "SETUP", raw, name);
  if (!passkey) return { ok: false, reason: "invalid" };
  return turnOn(userId, { lastStep: 0, passkeys: { create: passkey } }, signedInAt);
}

export async function addPasskey(userId: string, raw: unknown, name: string): Promise<"ok" | "invalid" | "exists"> {
  const passkey = await readNewPasskey(userId, "ADD", raw, name);
  if (!passkey) return "invalid";
  try {
    await prisma.passkey.create({ data: { ...passkey, userId } });
    return "ok";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return "exists";
      // Two-step login was reset in the meantime
      if (error.code === "P2003") return "invalid";
    }
    throw error;
  }
}

// Null if they have no passkey
export async function confirmOptions(userId: string): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const passkeys = await prisma.passkey.findMany({ where: { userId }, select: { id: true, transports: true } });
  if (passkeys.length === 0) return null;
  const options = await generateAuthenticationOptions({
    rpID: site().rpID,
    allowCredentials: passkeys.map(stored),
    userVerification: "required",
  });
  await saveChallenge(userId, "CONFIRM", options.challenge);
  return options;
}

// Each answer works once
export async function checkPasskey(userId: string, raw: unknown): Promise<boolean> {
  const { rpID, origin } = site();
  const ok = await verified(raw, async (response) => {
    const passkey = await prisma.passkey.findFirst({ where: { userId, id: String((response as { id?: unknown }).id) } });
    if (!passkey) return null;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge: spendChallenge(userId, "CONFIRM"),
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: { ...stored(passkey), publicKey: passkey.publicKey, counter: Number(passkey.counter) },
      requireUserVerification: true,
    });
    if (!verified) return null;
    // Only from the count that was checked, in case two arrive at once
    const { count } = await prisma.passkey.updateMany({
      where: { id: passkey.id, userId, counter: passkey.counter },
      data: { counter: authenticationInfo.newCounter, lastUsedAt: new Date() },
    });
    return count === 1 || null;
  });
  return ok === true;
}

// Never the last way to sign in
export async function removePasskey(userId: string, id: string): Promise<"ok" | "last" | "not_found"> {
  return prisma.$transaction(async (tx) => {
    // One at a time, so removing two at once can't leave none
    await tx.$queryRaw`SELECT "userId" FROM "TwoStep" WHERE "userId" = ${userId} FOR UPDATE`;
    const row = await tx.twoStep.findUnique({
      where: { userId },
      select: { secret: true, passkeys: { select: { id: true } } },
    });
    if (!row?.passkeys.some((p) => p.id === id)) return "not_found";
    if (!row.secret && row.passkeys.length === 1) return "last";
    await tx.passkey.delete({ where: { id } });
    return "ok";
  });
}

// So people can tell their devices apart in the list
export function deviceName(userAgent: string | null): string {
  const names: [RegExp, string][] = [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android.*Mobile/, "Android phone"],
    [/Android/, "Android tablet"],
    [/CrOS/, "Chromebook"],
    [/Windows/, "Windows computer"],
    [/Macintosh/, "Mac"],
    [/Linux/, "Linux computer"],
  ];
  return names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1] ?? "Device";
}
