import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { clearAttempts, takeAttempt, type Limit } from "./rate-limit";

// Someone at an unlocked computer shouldn't be able to guess the password
export const CHANGE_PASSWORD_LIMIT: Limit = { name: "change-password", max: 5, windowMinutes: 15, failClosed: true };

export const MIN_PASSWORD_LENGTH = 12;
// bcrypt ignores everything after this many bytes
const MAX_PASSWORD_BYTES = 72;

export type PasswordProblem = { field?: "current" | "next" | "confirm"; error: string };

export function checkNewPassword(current: string, next: string, confirm: string): PasswordProblem | null {
  if ([...next].length < MIN_PASSWORD_LENGTH) {
    return { field: "next", error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (Buffer.byteLength(next) > MAX_PASSWORD_BYTES) return { field: "next", error: "That password is too long." };
  if (next === current) return { field: "next", error: "Choose a password you aren't using now." };
  if (next !== confirm) return { field: "confirm", error: "The two passwords don't match." };
  return null;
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

  if (!(await takeAttempt(CHANGE_PASSWORD_LIMIT, userId))) {
    return { error: `Too many tries. Please try again in ${CHANGE_PASSWORD_LIMIT.windowMinutes} minutes.` };
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) {
    return { field: "current", error: "That isn't your current password." };
  }

  const passwordHash = await bcrypt.hash(next, 12);
  const changed = await prisma.$transaction(async (tx) => {
    // Only if nobody else changed it in the meantime
    const { count } = await tx.user.updateMany({
      where: { id: userId, passwordHash: user.passwordHash },
      data: { passwordHash },
    });
    if (count === 0) return false;
    const change = { changedAt: new Date(), keptSignIn: new Date(signedInAt) };
    await tx.passwordChange.upsert({ where: { userId }, create: { userId, ...change }, update: change });
    // Sign-in links already sent stop working too
    await tx.loginToken.deleteMany({ where: { userId } });
    return true;
  });
  if (!changed) return { error: "Your password was just changed somewhere else. Reload the page." };

  await clearAttempts(CHANGE_PASSWORD_LIMIT, userId);
  return null;
}
