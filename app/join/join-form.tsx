"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { PhoneField } from "@/components/phone-field";
import { joinAsTenant } from "./actions";

export function JoinForm({ token, email, name, phone, minLength }: { token: string; email: string; name: string; phone: string; minLength: number }) {
  const [state, action, pending] = useActionState(joinAsTenant, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      <FormField label="Your full name" name="name" autoComplete="name" defaultValue={state.values?.name ?? name} errors={state.fieldErrors?.name} />
      <PhoneField saved={phone} typed={state.values?.phone} errors={state.fieldErrors?.phone} required={false} />
      {/* Tells password managers which account this is */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <FormField
        label="Choose a password"
        name="next"
        type="password"
        autoComplete="new-password"
        hint={`At least ${minLength} characters. A few random words work well.`}
        errors={state.fieldErrors?.next}
      />
      <FormField label="Password again" name="confirm" type="password" autoComplete="new-password" errors={state.fieldErrors?.confirm} />
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Set up my account" pendingLabel="Setting up..." className="btn btn-primary w-full py-3" />
    </form>
  );
}
