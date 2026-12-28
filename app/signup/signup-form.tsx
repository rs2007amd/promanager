"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { useTurnstile } from "@/components/turnstile";
import { requestSignup, startTrialCompany } from "./actions";

export function SignupForm({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const [state, action, pending] = useActionState(requestSignup, {});
  const botCheck = useTurnstile(turnstileSiteKey, pending);

  if (state.ok) {
    return (
      <div className="space-y-2 rounded-2xl border border-line bg-surface p-5 text-center">
        <p className="font-semibold">Check your inbox</p>
        <p className="text-sm text-muted">
          We sent an email to <span className="font-medium break-all text-foreground">{state.values?.email}</span>. Use its link to continue. Not there? Check your spam folder.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5">
      <FormField label="Work email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} errors={state.fieldErrors?.email} />
      {botCheck.widget}
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} disabled={!botCheck.ready} label="Start free trial" pendingLabel="Sending..." className="btn btn-primary w-full py-3" />
    </form>
  );
}

export function StartForm({ token, email, minLength }: { token: string; email: string; minLength: number }) {
  const [state, action, pending] = useActionState(startTrialCompany, {});
  const field = (name: string) => ({ name, defaultValue: state.values?.[name], errors: state.fieldErrors?.[name] });

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      <FormField label="Your full name" autoComplete="name" {...field("name")} />
      <FormField label="Company name" autoComplete="organization" {...field("company")} />
      {/* Tells password managers which account this is */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <FormField
        label="Choose a password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${minLength} characters. A few random words work well.`}
        {...field("next")}
      />
      <FormField label="Password again" type="password" autoComplete="new-password" {...field("confirm")} />
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Create company" pendingLabel="Creating..." className="btn btn-primary w-full py-3" />
    </form>
  );
}
