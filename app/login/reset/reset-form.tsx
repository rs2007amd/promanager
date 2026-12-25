"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { completePasswordReset } from "../actions";

export function ResetForm({ token, email, minLength }: { token: string; email: string; minLength: number }) {
  const [state, action, pending] = useActionState(completePasswordReset, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {/* Tells password managers which account this is */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <FormField
        label="New password"
        name="next"
        type="password"
        autoComplete="new-password"
        hint={`At least ${minLength} characters. A few random words work well.`}
        errors={state.fieldErrors?.next}
      />
      <FormField
        label="New password again"
        name="confirm"
        type="password"
        autoComplete="new-password"
        errors={state.fieldErrors?.confirm}
      />
      <p className="text-sm text-muted">You&apos;ll be signed out on every device.</p>
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Save new password" className="btn btn-primary w-full py-3" />
    </form>
  );
}
