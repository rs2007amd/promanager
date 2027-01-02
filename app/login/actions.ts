"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isDisabled } from "@/lib/accounts";
import { resetPassword } from "@/lib/change-password";
import { clientIp } from "@/lib/client-ip";
import { contactOf, getContactEmail } from "@/lib/company-contact";
import { sendEmail } from "@/lib/email";
import type { FormState } from "@/lib/form-state";
import {
  LOGIN_LINK_IP_LIMIT,
  LOGIN_LINK_LIMIT,
  LOGIN_LINK_TTL_MINUTES,
  buildDisabledEmail,
  buildLoginLinkEmail,
  buildLoginLinkUrl,
  buildResetEmail,
  generateLoginToken,
  hashLoginToken,
  isLoginLinkEnabled,
  isWellFormedLoginToken,
  type LinkKind,
} from "@/lib/login-link";
import { PASSWORD_LIMIT, passwordSubject } from "@/lib/password-login";
import { clearAttempts, refundAttempt, takeAttempt } from "@/lib/rate-limit";
import { pathAfterFirstStep, safeRedirectPath } from "@/lib/safe-redirect";
import { TURNSTILE_FIELD, passesTurnstile } from "@/lib/turnstile";

type AccountLink = Exclude<LinkKind, "invite" | "join" | "signup" | "job">;

const BOT_CHECK_FAILED = "We couldn't confirm you're not a bot. Please try again.";
const ACCOUNT_DISABLED = "This account is turned off. Contact your property manager or administrator.";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address."));

export async function authenticate(
  _prev: string | undefined,
  formData: FormData
): Promise<string | undefined> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  try {
    // Sets the session cookie; wrong credentials throw CredentialsSignin
    await signIn("credentials", {
      email,
      password: formData.get("password"),
      [TURNSTILE_FIELD]: formData.get(TURNSTILE_FIELD) ?? "",
      redirect: false,
    });
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      if (error.code === "rate_limited") {
        return `Too many sign-in attempts. Please try again in ${PASSWORD_LIMIT.windowMinutes} minutes.`;
      }
      if (error.code === "disabled") return ACCOUNT_DISABLED;
      return error.code === "bot_check" ? BOT_CHECK_FAILED : "Invalid email or password.";
    }
    if (error instanceof AuthError) return "Something went wrong. Please try again.";
    throw error;
  }

  // Back to the page they were trying to open, if it's on this site and
  // belongs to their role; otherwise "/" sends them to their own home.
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  redirect(pathAfterFirstStep(safeRedirectPath(formData.get("callbackUrl")), user?.role));
}

export type LoginLinkState = { error?: string; sentTo?: string };

export async function requestLoginLink(_prev: LoginLinkState | undefined, formData: FormData) {
  return requestLink("sign-in", formData);
}

export async function requestPasswordReset(_prev: LoginLinkState | undefined, formData: FormData) {
  return requestLink("reset", formData);
}

// Emails a one-time link. The reply is the same whether or not the
// address has an account, so the form can't be used to find out who does.
async function requestLink(kind: AccountLink, formData: FormData): Promise<LoginLinkState> {
  // The page hides the option too; this stops direct calls to the action
  if (!isLoginLinkEnabled()) return { error: "Emailed links aren't available. Sign in with your password." };
  const parsed = emailSchema.safeParse(formData.get("email") ?? "");
  if (!parsed.success) return { error: "Enter a valid email address." };
  const email = parsed.data;

  const ip = clientIp(await headers());
  const tooMany: LoginLinkState = {
    error: `Too many links requested. Use the latest email, or try again in ${LOGIN_LINK_TTL_MINUTES} minutes.`,
  };
  if (ip && !(await takeAttempt(LOGIN_LINK_IP_LIMIT, ip))) return tooMany;
  if (!(await passesTurnstile(formData.get(TURNSTILE_FIELD)))) return { error: BOT_CHECK_FAILED };
  // Counted for every address, with or without an account
  if (!(await takeAttempt(LOGIN_LINK_LIMIT, email))) return tooMany;

  // Runs once the reply is sent, so neither its speed nor a failed email
  // shows whether the account exists.
  const callbackUrl = safeRedirectPath(formData.get("callbackUrl"));
  after(() => sendLink(kind, email, callbackUrl));
  return { sentTo: email };
}

async function sendLink(kind: AccountLink, email: string, callbackUrl: string | undefined) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, role: true, company: { select: { id: true, name: true } } },
  });
  if (!user) return;
  // The page can't say this, because anyone can type in any address
  if (await isDisabled(user.id)) {
    try {
      const contactEmail = user.role === "TENANT" && user.company ? await getContactEmail(user.company.id) : null;
      const contact = contactEmail && contactOf(user.company!.name, contactEmail);
      await sendEmail({ to: email, ...buildDisabledEmail({ name: user.name, kind, contact }) });
    } catch (error) {
      console.error("Account turned off email failed", error);
      await refundAttempt(LOGIN_LINK_LIMIT, email);
    }
    return;
  }

  const now = new Date();
  const { token, tokenHash } = generateLoginToken(kind);
  await prisma.$transaction([
    // Tidy up links that expired
    prisma.loginToken.deleteMany({
      where: { userId: user.id, expiresAt: { lte: now } },
    }),
    // Only the newest link works
    prisma.loginToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.loginToken.create({
      data: {
        tokenHash,
        userId: user.id,
        expiresAt: new Date(now.getTime() + LOGIN_LINK_TTL_MINUTES * 60_000),
      },
    }),
  ]);

  const url = buildLoginLinkUrl(token, callbackUrl, kind);
  if (process.env.NODE_ENV !== "production") {
    // Lets you test locally without a mail account
    console.log(`[dev] ${kind} link for ${email}: ${url}`);
  }

  const message = (kind === "reset" ? buildResetEmail : buildLoginLinkEmail)({ name: user.name, url });
  try {
    await sendEmail({ to: email, ...message });
  } catch (error) {
    console.error("Link email failed", error);
    await prisma.loginToken.deleteMany({ where: { tokenHash } });
    await refundAttempt(LOGIN_LINK_LIMIT, email);
  }
}

// Second step of link sign-in. The link opens a page with a button instead of
// signing in on page load, because some mail scanners open every link in an
// email and would otherwise use up the token.
export async function completeLoginLink(
  _prev: string | undefined,
  formData: FormData
): Promise<string | undefined> {
  const token = formData.get("token");
  const expired = "This sign-in link has expired or was already used. Request a new one.";
  if (!isWellFormedLoginToken(token)) return expired;

  const row = await prisma.loginToken.findUnique({
    where: { tokenHash: hashLoginToken(token) },
    select: { user: { select: { role: true } } },
  });
  if (!row) return expired;

  try {
    await signIn("email-link", { token, redirect: false });
  } catch (error) {
    if (error instanceof AuthError) {
      return error.type === "CredentialsSignin" ? expired : "Something went wrong. Please try again.";
    }
    throw error;
  }

  redirect(pathAfterFirstStep(safeRedirectPath(formData.get("callbackUrl")), row.user.role));
}

// Sets the new password. They sign in with it afterwards, so managers and
// admins still go through two-step login.
export async function completePasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await resetPassword({
    token: formData.get("token"),
    next: String(formData.get("next") ?? ""),
    confirm: String(formData.get("confirm") ?? ""),
  });
  if (!result.ok) {
    const { problem } = result;
    if (problem?.field) return { fieldErrors: { [problem.field]: [problem.error] } };
    return { error: "This link has expired or was already used. Request a new one from the sign-in page." };
  }

  // Wrong guesses from before shouldn't keep them out now
  await clearAttempts(PASSWORD_LIMIT, passwordSubject(result.email, clientIp(await headers())));
  redirect("/login?reset=done");
}
