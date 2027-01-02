"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SetupSteps } from "@/components/two-step-setup";
import type { SetupInfo } from "@/lib/two-step";

export function OfferTwoStep({ setup: latest }: { setup: SetupInfo | null }) {
  const router = useRouter();
  // Kept from the first render, so the page updating behind it can't hide the
  // recovery codes before they are saved
  const [setup] = useState(latest);
  const [started, setStarted] = useState(false);

  if (setup && started) return <SetupSteps initial={setup} onDone={() => router.push("/tenant")} />;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">Your account is ready</h1>
        <p className="text-sm text-muted">
          {setup
            ? "You can make it safer with two-step login: a quick check with your fingerprint, face, PIN or an app when you sign in. You can also do this later on the Security page."
            : "Two-step login is on."}
        </p>
      </div>
      {setup && (
        <button type="button" onClick={() => setStarted(true)} className="btn btn-primary w-full py-3">
          Set up two-step login
        </button>
      )}
      <Link href="/tenant" className={`btn w-full py-3 ${setup ? "btn-secondary" : "btn-primary"}`}>
        {setup ? "Skip for now" : "Continue"}
      </Link>
    </div>
  );
}
