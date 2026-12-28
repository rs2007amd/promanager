"use client";

import { useActionState } from "react";
import { updatePassword } from "@/app/password-actions";
import { FormField } from "./form-field";
import { FormMessage, SubmitButton } from "./form-status";

// `hasPassword` is false for someone who has only used emailed links so far
export function ChangePasswordCard({ email, minLength, hasPassword = true }: { email: string; minLength: number; hasPassword?: boolean }) {
  const [state, action, pending] = useActionState(updatePassword, {});
  const title = hasPassword ? "Change password" : "Set a password";
  const errors = (name: string) => state.fieldErrors?.[name];

  return (
    <section className="card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">{hasPassword ? "Password" : title}</h2>
        <p className="text-sm text-muted">
          {hasPassword
            ? "Changing it signs you out on your other devices."
            : "You sign in with an emailed link and have no password yet. With one, you can use either. Setting it signs you out on your other devices."}
        </p>
      </div>
      <form action={action} aria-label={title} className="space-y-4">
        {/* Tells password managers which account this is */}
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        {hasPassword && (
          <FormField label="Current password" name="current" type="password" autoComplete="current-password" errors={errors("current")} />
        )}
        <FormField
          label="New password"
          name="next"
          type="password"
          autoComplete="new-password"
          hint={`At least ${minLength} characters. A few random words work well.`}
          errors={errors("next")}
        />
        <FormField label="New password again" name="confirm" type="password" autoComplete="new-password" errors={errors("confirm")} />
        <FormMessage error={state.error} success={state.message} />
        <SubmitButton pending={pending} label={title} />
      </form>
    </section>
  );
}
