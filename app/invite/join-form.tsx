"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { joinCompany } from "./actions";

type Props = { token: string; email: string; company: string; returning: boolean; minLength: number };

export function JoinForm({ token, email, company, returning, minLength }: Props) {
  const [state, action, pending] = useActionState(joinCompany, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {!returning && (
        <>
          <FormField label="Your full name" name="name" autoComplete="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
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
        </>
      )}
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label={`Join ${company}`} pendingLabel="Joining..." className="btn btn-primary w-full py-3" />
    </form>
  );
}
