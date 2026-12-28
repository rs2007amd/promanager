import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MIN_PASSWORD_LENGTH } from "@/lib/change-password";
import { getSignup, signupOpen } from "@/lib/signup";
import { Shell } from "../shell";
import { StartForm } from "../signup-form";

export const metadata: Metadata = {
  title: "Create your company",
  // Keep the token in this page's URL out of Referer headers
  referrer: "no-referrer",
};
// Open or closed is decided by a setting, not when the site is built
export const dynamic = "force-dynamic";

export default async function StartPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  if (!signupOpen()) notFound();
  const { token } = await searchParams;
  // Only looks it up. Some mail scanners open every link, so creating takes the button.
  const signup = await getSignup(token);

  if (!signup) {
    return (
      <Shell title="Link not valid" text="It has expired, was already used, or a newer one was sent. If you created your company already, just sign in.">
        <div className="grid grid-cols-2 gap-3">
          <Link href="/signup" className="btn btn-primary">
            Start again
          </Link>
          <Link href="/login" className="btn btn-secondary">
            Sign in
          </Link>
        </div>
      </Shell>
    );
  }
  return (
    <Shell
      title="Create your company"
      text={
        <>
          You sign in as <span className="font-medium break-all text-foreground">{signup.email}</span>. Next, you set up a quick check that keeps your account safe.
        </>
      }
    >
      <StartForm token={token as string} email={signup.email} minLength={MIN_PASSWORD_LENGTH} />
    </Shell>
  );
}
