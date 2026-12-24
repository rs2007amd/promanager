"use client";

import { useActionState } from "react";
import Link from "next/link";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { completeLoginLink } from "../actions";

export function VerifyForm({ token, callbackUrl }: { token: string; callbackUrl?: string }) {
  const [error, action, pending] = useActionState(completeLoginLink, undefined);

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      <FormMessage error={error} />
      {error ? (
        <Link href="/login" className="btn btn-primary w-full py-3">
          Back to sign in
        </Link>
      ) : (
        <SubmitButton
          pending={pending}
          label="Sign in"
          pendingLabel="Signing in..."
          className="btn btn-primary w-full py-3"
        />
      )}
    </form>
  );
}
