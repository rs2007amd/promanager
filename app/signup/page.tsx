import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FREE_UNITS, TRIAL_DAYS } from "@/lib/plan-rules";
import { signupOpen } from "@/lib/signup";
import { turnstileSiteKey } from "@/lib/turnstile";
import { Shell } from "./shell";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Start free trial" };
// Open or closed is decided by a setting, not when the site is built
export const dynamic = "force-dynamic";

export default function SignupPage() {
  if (!signupOpen()) notFound();
  return (
    <Shell
      title="Start your free trial"
      text={`Everything free for ${TRIAL_DAYS} days, no card needed. After that, up to ${FREE_UNITS} units stay free.`}
    >
      <SignupForm turnstileSiteKey={turnstileSiteKey()} />
      <p className="text-center text-sm text-muted">
        Have an account?{" "}
        <Link href="/login" className="font-medium text-brand hover:underline">
          Sign in
        </Link>
      </p>
    </Shell>
  );
}
