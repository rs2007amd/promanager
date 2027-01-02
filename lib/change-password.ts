import bcrypt from "bcryptjs";
import type { Prisma } from "./generated/prisma/client";
import { hashLoginToken, isWellFormedLoginToken } from "./login-link";
import { prisma } from "./prisma";
import { clearAttempts, takeAttempt, type Limit } from "./rate-limit";

// Someone at an unlocked computer shouldn't be able to guess the password
export const CHANGE_PASSWORD_LIMIT: Limit = { name: "change-password", max: 5, windowMinutes: 15, failClosed: true };

export const MIN_PASSWORD_LENGTH = 12;
// bcrypt ignores everything after this many bytes
const MAX_PASSWORD_BYTES = 72;

export type PasswordProblem = { field?: "current" | "next" | "confirm"; error: string };

// `current` is null when they don't have to know it
export function checkNewPassword(current: string | null, next: string, confirm: string): PasswordProblem | null {
  if ([...next].length < MIN_PASSWORD_LENGTH) {
    return { field: "next", error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (Buffer.byteLength(next) > MAX_PASSWORD_BYTES) return { field: "next", error: "That password is too long." };
  if (next === current) return { field: "next", error: "Choose a password you aren't using now." };
  if (next !== confirm) return { field: "confirm", error: "The two passwords don't match." };
  return null;
}

// Ends this person's sessions and cancels links already emailed to them.
// `keep` is the sign-in time of the one session that stays, if any.
export async function endSessions(tx: Prisma.TransactionClient, userId: string, keep: number | null) {
  // -1 is never a sign-in time
  const change = { changedAt: new Date(), keptSignIn: new Date(keep ?? -1) };
  await tx.passwordChange.upsert({ where: { userId }, create: { userId, ...change }, update: change });
  await tx.loginToken.deleteMany({ where: { userId } });
}

// For a manager resetting a tenant's password. Ends all their sessions, in
// case someone else had got in.
export async function replacePassword(userId: string, password: string) {
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await endSessions(tx, userId, null);
  });
}

export type ResetResult = { ok: true; email: string } | { ok: false; reason: "expired" | "invalid"; problem?: PasswordProblem };

// Sets a new password with an emailed link, and ends all sessions. Two-step
// login is left as it is, so the link alone doesn't open a manager's account.
export async function resetPassword(input: { token: unknown; next: string; confirm: string }): Promise<ResetResult> {
  const { token, next, confirm } = input;
  const expired: ResetResult = { ok: false, reason: "expired" };
  if (!isWellFormedLoginToken(token)) return expired;
  const usable = () => ({ tokenHash: hashLoginToken(token, "reset"), usedAt: null, expiresAt: { gt: new Date() } });
  if (!(await prisma.loginToken.findFirst({ where: usable() }))) return expired;

  // A typing mistake doesn't use up the link
  const problem = checkNewPassword(null, next, confirm);
  if (problem) return { ok: false, reason: "invalid", problem };

  const passwordHash = await bcrypt.hash(next, 12);
  return prisma.$transaction(async (tx) => {
    // One statement, so the link can't be used twice at once
    const claimed = await tx.loginToken.updateMany({ where: usable(), data: { usedAt: new Date() } });
    if (claimed.count !== 1) return expired;
    const { user } = await tx.loginToken.findUniqueOrThrow({
      where: { tokenHash: usable().tokenHash },
      select: { user: { select: { id: true, email: true, accountState: { select: { disabledAt: true } } } } },
    });
    if (user.accountState?.disabledAt) return expired;
    await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
    await endSessions(tx, user.id, null);
    return { ok: true, email: user.email! };
  });
}

// Asks for the password again, with a limit on wrong tries. `hash` is the
// stored one it matched.
async function matchPassword(userId: string, password: string): Promise<{ hash: string } | { problem: PasswordProblem }> {
  if (!(await takeAttempt(CHANGE_PASSWORD_LIMIT, userId))) {
    return { problem: { error: `Too many tries. Please try again in ${CHANGE_PASSWORD_LIMIT.windowMinutes} minutes.` } };
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return { problem: { field: "current", error: "That isn't your current password." } };
  }
  return { hash: user.passwordHash };
}

export async function checkCurrentPassword(userId: string, password: string): Promise<PasswordProblem | null> {
  const result = await matchPassword(userId, password);
  if ("problem" in result) return result.problem;
  await clearAttempts(CHANGE_PASSWORD_LIMIT, userId);
  return null;
}

// Whether they chose a password in the last minutes, so needn't be asked for it
export async function justChosePassword(userId: string, minutes: number): Promise<boolean> {
  const since = new Date(Date.now() - minutes * 60_000);
  return (await prisma.passwordChange.count({ where: { userId, changedAt: { gt: since } } })) > 0;
}

export async function hasPassword(userId: string): Promise<boolean> {
  return (await prisma.user.count({ where: { id: userId, passwordHash: "" } })) === 0;
}

// For someone who joined by invitation before that asked for a password. There
// is none to ask for, and they did the second step to get here. Never replaces
// a password, whatever the page sent.
export async function setFirstPassword(input: {
  userId: string;
  signedInAt: number;
  next: string;
  confirm: string;
}): Promise<PasswordProblem | null> {
  const { userId, signedInAt, next, confirm } = input;
  const problem = checkNewPassword(null, next, confirm);
  if (problem) return problem;
  const already = { error: "Your account already has a password. Reload the page to change it." };
  if (await hasPassword(userId)) return already;

  const passwordHash = await bcrypt.hash(next, 12);
  return prisma.$transaction(async (tx) => {
    // Checked again in the same statement, so two at once can't both do it
    const { count } = await tx.user.updateMany({ where: { id: userId, passwordHash: "" }, data: { passwordHash } });
    if (count === 0) return already;
    await endSessions(tx, userId, signedInAt);
    return null;
  });
}

// Sets a new password and ends every other session of this person. The one
// they are using, recognised by when it was signed in, stays.
export async function changePassword(input: {
  userId: string;
  signedInAt: number;
  current: string;
  next: string;
  confirm: string;
}): Promise<PasswordProblem | null> {
  const { userId, signedInAt, current, next, confirm } = input;
  const problem = checkNewPassword(current, next, confirm);
  if (problem) return problem;

  const match = await matchPassword(userId, current);
  if ("problem" in match) return match.problem;

  const passwordHash = await bcrypt.hash(next, 12);
  const changed = await prisma.$transaction(async (tx) => {
    // Only if nobody else changed it in the meantime
    const { count } = await tx.user.updateMany({
      where: { id: userId, passwordHash: match.hash },
      data: { passwordHash },
    });
    if (count === 0) return false;
    await endSessions(tx, userId, signedInAt);
    return true;
  });
  if (!changed) return { error: "Your password was just changed somewhere else. Reload the page." };

  await clearAttempts(CHANGE_PASSWORD_LIMIT, userId);
  return null;
}
