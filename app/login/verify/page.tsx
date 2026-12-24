import type { Metadata } from "next";
import Link from "next/link";
import { AlertIcon, LogoIcon, MailIcon } from "@/components/icons";
import { prisma } from "@/lib/prisma";
import { hashLoginToken, isWellFormedLoginToken } from "@/lib/login-link";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = {
  title: "Sign in with email link",
  // Keep the token in this page's URL out of Referer headers
  referrer: "no-referrer",
};

export default async function VerifyLoginLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[]; callbackUrl?: string | string[] }>;
}) {
  const { token, callbackUrl } = await searchParams;

  // Only looks the token up; it is used when the button below is pressed
  const row = isWellFormedLoginToken(token)
    ? await prisma.loginToken.findUnique({
        where: { tokenHash: hashLoginToken(token) },
        select: { usedAt: true, expiresAt: true, user: { select: { email: true } } },
      })
    : null;
  const valid = !!row && !row.usedAt && row.expiresAt > new Date();

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>

        {valid ? (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Finish signing in</h1>
              <p className="text-sm text-muted">
                Continue as <span className="font-medium break-all text-foreground">{row.user.email}</span>.
              </p>
            </div>
            <VerifyForm
              token={token as string}
              callbackUrl={typeof callbackUrl === "string" ? callbackUrl : undefined}
            />
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Link expired</h1>
              <p className="text-sm text-muted">
                This sign-in link has expired or was already used. Links work once, for 15 minutes.
              </p>
            </div>
            <p role="alert" className="alert alert-error">
              <AlertIcon className="mt-0.5 size-4 shrink-0" />
              <span>Request a new link from the sign-in page.</span>
            </p>
            <Link href="/login" className="btn btn-primary w-full py-3">
              <MailIcon />
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
