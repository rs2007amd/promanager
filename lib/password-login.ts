import bcrypt from "bcryptjs";
import { isDisabled } from "./accounts";
import { prisma } from "./prisma";
import { clearAttempts, refundAttempt, takeAttempt, type Limit } from "./rate-limit";
import type { Role } from "./roles";
import { passesTurnstile } from "./turnstile";

// Counted per email *and* address: counting by email alone would let anyone
// lock a tenant out by typing wrong passwords for them.
export const PASSWORD_LIMIT: Limit = { name: "password", max: 5, windowMinutes: 15 };
// Higher, because a whole office or building can share one address
export const PASSWORD_IP_LIMIT: Limit = { name: "password-ip", max: 30, windowMinutes: 15 };

export function passwordSubject(email: string, ip: string | null): string {
  return `${email}|${ip ?? "unknown"}`;
}

// Hash of a random value nobody knows. Compared when the email has no
// account or no password, so the reply takes as long as it does for a real one.
const NO_ACCOUNT_HASH = "$2b$12$OwphZ7boQFAx0gOnKjftDOqUJfyEiDCi9WUSVbAWZE7JcD24Ls5Bi";

export type PasswordLoginResult =
  | { ok: true; user: { id: string; name: string; email: string; role: Role } }
  | { ok: false; reason: "invalid" | "rate_limited" | "bot_check" | "disabled" };

export async function checkPasswordLogin(input: {
  email: string;
  password: string;
  turnstileToken: unknown;
  ip: string | null;
}): Promise<PasswordLoginResult> {
  const { ip, password } = input;
  // Emails are stored lowercase; accept "Pat@Gmail.com" too
  const email = input.email.trim().toLowerCase();
  const subject = passwordSubject(email, ip);

  if (ip && !(await takeAttempt(PASSWORD_IP_LIMIT, ip))) return { ok: false, reason: "rate_limited" };
  if (!(await passesTurnstile(input.turnstileToken))) return { ok: false, reason: "bot_check" };
  if (!(await takeAttempt(PASSWORD_LIMIT, subject))) return { ok: false, reason: "rate_limited" };

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, role: true, passwordHash: true },
  });
  const matches = await bcrypt.compare(password, user?.passwordHash || NO_ACCOUNT_HASH);
  if (!user?.passwordHash || !matches) return { ok: false, reason: "invalid" };

  // Said only after the right password, so it tells strangers nothing
  if (await isDisabled(user.id)) return { ok: false, reason: "disabled" };

  // Only failures count
  await Promise.all([clearAttempts(PASSWORD_LIMIT, subject), ip && refundAttempt(PASSWORD_IP_LIMIT, ip)]);
  return { ok: true, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}
