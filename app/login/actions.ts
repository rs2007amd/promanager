"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import {
  LOGIN_LINK_MAX_PER_WINDOW,
  LOGIN_LINK_TTL_MINUTES,
  buildLoginLinkEmail,
  buildLoginLinkUrl,
  generateLoginToken,
  hashLoginToken,
  isLoginLinkEnabled,
  isWellFormedLoginToken,
} from "@/lib/login-link";
import { pathForRole, safeRedirectPath } from "@/lib/safe-redirect";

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
      redirect: false,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return error.type === "CredentialsSignin"
        ? "Invalid email or password."
        : "Something went wrong. Please try again.";
    }
    throw error;
  }

  // Back to the page they were trying to open, if it's on this site and
  // belongs to their role; otherwise "/" sends them to their own home.
  const user = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  redirect(pathForRole(safeRedirectPath(formData.get("callbackUrl")), user?.role));
}

export type LoginLinkState = { error?: string; sentTo?: string };

// Emails a one-time sign-in link. The reply is the same whether or not the
// address has an account, so the form can't be used to find out who does.
export async function requestLoginLink(
  _prev: LoginLinkState | undefined,
  formData: FormData
): Promise<LoginLinkState> {
  // The page hides the option too; this stops direct calls to the action
  if (!isLoginLinkEnabled()) return { error: "Email sign-in links aren't available. Sign in with your password." };
  const parsed = emailSchema.safeParse(formData.get("email") ?? "");
  if (!parsed.success) return { error: "Enter a valid email address." };
  const email = parsed.data;
  const sent: LoginLinkState = { sentTo: email };

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true },
  });
  if (!user) return sent;

  const now = new Date();
  const windowStart = new Date(now.getTime() - LOGIN_LINK_TTL_MINUTES * 60_000);
  const recent = await prisma.loginToken.count({
    where: { userId: user.id, createdAt: { gt: windowStart } },
  });
  if (recent >= LOGIN_LINK_MAX_PER_WINDOW) {
    return {
      error: `Too many sign-in links requested. Use the latest email, or try again in ${LOGIN_LINK_TTL_MINUTES} minutes.`,
    };
  }

  const { token, tokenHash } = generateLoginToken();
  await prisma.$transaction([
    // Tidy up rows that no longer count toward the limit above
    prisma.loginToken.deleteMany({
      where: { userId: user.id, createdAt: { lte: windowStart } },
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

  const callbackUrl = safeRedirectPath(formData.get("callbackUrl"));
  const url = buildLoginLinkUrl(token, callbackUrl);
  if (process.env.NODE_ENV !== "production") {
    // Lets you test locally without a mail account
    console.log(`[dev] sign-in link for ${email}: ${url}`);
  }

  try {
    await sendEmail({ to: email, ...buildLoginLinkEmail({ name: user.name, url }) });
  } catch (error) {
    console.error("Sign-in link email failed", error);
    await prisma.loginToken.deleteMany({ where: { tokenHash } });
    return { error: "We couldn't send the email right now. Try again, or sign in with your password." };
  }

  return sent;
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

  redirect(pathForRole(safeRedirectPath(formData.get("callbackUrl")), row.user.role));
}
