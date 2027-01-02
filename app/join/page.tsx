import type { Metadata } from "next";
import Link from "next/link";
import { LogoIcon } from "@/components/icons";
import { MIN_PASSWORD_LENGTH } from "@/lib/change-password";
import { getTenantInvitation } from "@/lib/tenant-invites";
import { JoinForm } from "./join-form";

export const metadata: Metadata = {
  title: "Invitation",
  // Keep the token in this page's URL out of Referer headers
  referrer: "no-referrer",
};

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  // Only looks it up. Some mail scanners open every link, so joining takes the button.
  const invitation = await getTenantInvitation(token);

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <LogoIcon className="size-5" />
        </span>
        {invitation ? (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Set up your account</h1>
              <p className="text-sm break-words text-muted">
                {invitation.company} invited you as a tenant. You sign in with{" "}
                <span className="font-medium break-all text-foreground">{invitation.email}</span>.
              </p>
            </div>
            <JoinForm token={token as string} email={invitation.email} name={invitation.name} phone={invitation.phone} minLength={MIN_PASSWORD_LENGTH} />
            <p className="text-xs text-muted">{invitation.company} can see your name, phone number and email address.</p>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <h1 className="text-3xl font-semibold tracking-tight">Invitation not valid</h1>
              <p className="text-sm text-muted">
                It has expired, was cancelled, was already used, or a newer one was sent. Ask your property manager for a
                new one. If you set up your account already, just sign in.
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
