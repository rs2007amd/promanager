import { isDisabled } from "./accounts";
import { sendEmail } from "./email";
import { buildLoginLinkUrl, buildResetEmail, generateLoginToken } from "./login-link";
import { prisma } from "./prisma";
import type { ManagerFilters } from "./property-access";
import { refundAttempt, takeAttempt, type Limit } from "./rate-limit";

// Longer than for someone who asks on the sign-in page and is waiting for it
export const TENANT_RESET_HOURS = 24;
// So nobody can use us to flood a mailbox. Apart from the limit on links the
// tenant asks for, so a manager can't use that up for them.
const LIMIT: Limit = { name: "tenant-reset", max: 5, windowMinutes: 24 * 60, failClosed: true };

export type TenantResetResult = { ok: true; email: string } | { ok: false; reason: "not_found" | "no_login" | "disabled" | "too_many" | "not_sent" };

// A manager sends a tenant the same kind of link as "Forgot password?". The
// manager never sees it, and nothing changes until the tenant uses it.
export async function sendTenantReset(mine: ManagerFilters, tenantId: string): Promise<TenantResetResult> {
  const [tenant, manager] = await Promise.all([
    prisma.tenant.findFirst({ where: { AND: [mine.editableTenant, { id: tenantId }] }, select: { user: { select: { id: true, name: true, email: true } } } }),
    prisma.user.findUniqueOrThrow({ where: { id: mine.userId }, select: { name: true, company: { select: { name: true } } } }),
  ]);
  if (!tenant) return { ok: false, reason: "not_found" };
  const { id: userId, name, email } = tenant.user;
  if (!email) return { ok: false, reason: "no_login" };
  if (await isDisabled(userId)) return { ok: false, reason: "disabled" };
  if (!(await takeAttempt(LIMIT, tenantId))) return { ok: false, reason: "too_many" };

  const { token, tokenHash } = generateLoginToken("reset");
  const now = new Date();
  await prisma.loginToken.create({ data: { tokenHash, userId, expiresAt: new Date(now.getTime() + TENANT_RESET_HOURS * 60 * 60_000) } });
  const url = buildLoginLinkUrl(token, undefined, "reset");
  // Lets you test locally without a mail account
  if (process.env.NODE_ENV === "development") console.log(`[dev] reset link for ${email}: ${url}`);
  try {
    const { sent } = await sendEmail({ to: email, ...buildResetEmail({ name, url, from: { manager: manager.name, company: manager.company!.name, hours: TENANT_RESET_HOURS } }) });
    if (!sent && process.env.NODE_ENV === "production") throw new Error("Email isn't set up");
  } catch (error) {
    console.error("Tenant reset email failed", error);
    await prisma.loginToken.deleteMany({ where: { tokenHash } });
    await refundAttempt(LIMIT, tenantId);
    return { ok: false, reason: "not_sent" };
  }
  // Only the newest link works. Done last, so an earlier one isn't lost when
  // this email can't be sent.
  await prisma.loginToken.updateMany({ where: { userId, usedAt: null, createdAt: { lte: now }, NOT: { tokenHash } }, data: { usedAt: now } });
  return { ok: true, email };
}
