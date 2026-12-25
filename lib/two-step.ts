import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";
import { clearAttempts, takeAttempt, type Limit } from "./rate-limit";
import { base32, matchTotpStep } from "./totp";

// Two-step login for managers: a code from an authenticator app, or a
// one-time recovery code, after the password or emailed link.

// Reaching this step takes the password, so it is counted per account. If
// counting fails, the attempt is refused: 6 digits must never be guessable.
export const TWO_STEP_LIMIT: Limit = { name: "two-step", max: 5, windowMinutes: 15, failClosed: true };
// How long someone may take between the two steps
export const TWO_STEP_MINUTES = 15;
const RECOVERY_CODES = 10;

function derivedKey(purpose: string): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return Buffer.from(hkdfSync("sha256", secret, "", `promanager two-step ${purpose}`, 32));
}

// Encrypts for one purpose and one user (`context`), so a value copied from
// another account, or used for something else, doesn't open.
export function seal(plain: Uint8Array, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey("encryption"), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal(sealed: string, context: string): Buffer | null {
  try {
    const raw = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", derivedKey("encryption"), raw.subarray(0, 12), {
      authTagLength: 16,
    })
      .setAAD(Buffer.from(context))
      .setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  } catch {
    return null;
  }
}

// A new secret for the setup page. The sealed copy travels through the form,
// so nothing is stored until a code proves the app was set up correctly.
export function newSetup(userId: string, now = Date.now()): { secret: Buffer; sealed: string } {
  const secret = randomBytes(20);
  const expires = Buffer.alloc(8);
  expires.writeBigUInt64BE(BigInt(now + TWO_STEP_MINUTES * 60_000));
  return { secret, sealed: seal(Buffer.concat([expires, secret]), `setup:${userId}`) };
}

export function openSetup(userId: string, sealed: unknown, now = Date.now()): Buffer | null {
  const plain = typeof sealed === "string" ? unseal(sealed, `setup:${userId}`) : null;
  if (!plain || Number(plain.readBigUInt64BE()) < now) return null;
  return plain.subarray(8);
}

// 80 random bits each, shown as XXXX-XXXX-XXXX-XXXX
export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODES }, () => base32(randomBytes(10)).match(/.{4}/g)!.join("-"));
}

// People type codes with spaces, dashes and small letters
export function normalizeCode(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, 100).replace(/[\s-]/g, "").toUpperCase() : "";
}

function hashRecoveryCode(code: string): string {
  return createHmac("sha256", derivedKey("recovery codes")).update(normalizeCode(code)).digest("hex");
}

export async function hasTwoStep(userId: string): Promise<boolean> {
  return (await prisma.twoStep.count({ where: { userId } })) > 0;
}

export type SetupResult = { ok: true; recoveryCodes: string[] } | { ok: false; reason: "expired" | "invalid" | "exists" };

export async function finishSetup(userId: string, sealed: unknown, rawCode: unknown): Promise<SetupResult> {
  const secret = openSetup(userId, sealed);
  if (!secret) return { ok: false, reason: "expired" };
  const step = matchTotpStep(secret, normalizeCode(rawCode));
  if (step === null) return { ok: false, reason: "invalid" };

  const recoveryCodes = newRecoveryCodes();
  try {
    await prisma.twoStep.create({
      data: {
        userId,
        secret: seal(secret, `secret:${userId}`),
        lastStep: step,
        recoveryCodes: { create: recoveryCodes.map((code) => ({ codeHash: hashRecoveryCode(code) })) },
      },
    });
  } catch (error) {
    // Never replaces an existing setup, even if two arrive at once
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, reason: "exists" };
    }
    throw error;
  }
  return { ok: true, recoveryCodes };
}

export type CodeResult = "ok" | "invalid" | "rate_limited";

// Checks a code from the app or a recovery code. Each works only once.
export async function checkTwoStepCode(userId: string, rawCode: unknown): Promise<CodeResult> {
  if (!(await takeAttempt(TWO_STEP_LIMIT, userId))) return "rate_limited";
  const code = normalizeCode(rawCode);
  const accepted = /^\d{6}$/.test(code) ? await spendAppCode(userId, code) : await spendRecoveryCode(userId, code);
  if (!accepted) return "invalid";
  await clearAttempts(TWO_STEP_LIMIT, userId);
  return "ok";
}

async function spendAppCode(userId: string, code: string): Promise<boolean> {
  const row = await prisma.twoStep.findUnique({ where: { userId } });
  if (!row) return false;
  const secret = unseal(row.secret, `secret:${userId}`);
  if (!secret) {
    console.error("Two-step secret can't be read. Was AUTH_SECRET changed? See two-step:reset in the README.");
    return false;
  }
  const step = matchTotpStep(secret, code);
  if (step === null) return false;
  // One statement, so the same code can't be used twice even at the same moment
  const used = await prisma.twoStep.updateMany({
    where: { userId, lastStep: { lt: step } },
    data: { lastStep: step },
  });
  return used.count === 1;
}

async function spendRecoveryCode(userId: string, code: string): Promise<boolean> {
  if (!/^[A-Z2-7]{16}$/.test(code)) return false;
  const used = await prisma.recoveryCode.deleteMany({ where: { userId, codeHash: hashRecoveryCode(code) } });
  return used.count === 1;
}

export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = newRecoveryCodes();
  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.recoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })) }),
  ]);
  return codes;
}

// The next sign-in then starts setup again
export async function removeTwoStep(userId: string): Promise<void> {
  await prisma.twoStep.deleteMany({ where: { userId } });
}
