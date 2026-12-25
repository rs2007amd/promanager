"use client";

import { useActionState } from "react";
import { updatePassword } from "@/app/password-actions";
import { FormField } from "./form-field";
import { FormMessage, SubmitButton } from "./form-status";

export function ChangePasswordCard({ email, minLength }: { email: string; minLength: number }) {
  const [state, action, pending] = useActionState(updatePassword, {});
  const errors = (name: string) => state.fieldErrors?.[name];

  return (
    <section className="card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">Password</h2>
        <p className="text-sm text-muted">Changing it signs you out on your other devices.</p>
      </div>
      <form action={action} aria-label="Change password" className="space-y-4">
        {/* Tells password managers which account this is */}
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <FormField label="Current password" name="current" type="password" autoComplete="current-password" errors={errors("current")} />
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
        <SubmitButton pending={pending} label="Change password" />
      </form>
    </section>
  );
}
