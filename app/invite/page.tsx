import type { Metadata } from "next";
import Link from "next/link";
import { LogoIcon } from "@/components/icons";
import { getInvitation } from "@/lib/team";
import { JoinForm } from "./join-form";

export const metadata: Metadata = {
  title: "Invitation",
  // Keep the token in this page's URL out of Referer headers
  referrer: "no-referrer",
};

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  // Only looks it up. Some mail scanners open every link, so joining takes the button.
  const invitation = await getInvitation(token);

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>
        {invitation ? (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight break-words">Join {invitation.company}</h1>
              <p className="text-sm text-muted">
                You&apos;re invited to manage properties for {invitation.company} as{" "}
                <span className="font-medium break-all text-foreground">{invitation.email}</span>. Next, you set up a
                quick check that keeps your account safe.
              </p>
            </div>
            <JoinForm token={token as string} company={invitation.company} returning={invitation.returning} />
            <p className="text-xs text-muted">
              Later you sign in with a link we email you. If you&apos;d rather use a password, choose &quot;Forgot
              password?&quot; on the sign-in page to make one.
            </p>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Invitation not valid</h1>
              <p className="text-sm text-muted">
                It has expired, was cancelled, was already used, or a newer one was sent. Ask the person who invited you
                for a new one. If you joined already, just sign in.
              </p>
            </div>
            <Link href="/login" className="btn btn-primary w-full py-3">
              Go to sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
