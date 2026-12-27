"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { joinCompany } from "./actions";

export function JoinForm({ token, company, returning }: { token: string; company: string; returning: boolean }) {
  const [state, action, pending] = useActionState(joinCompany, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {!returning && (
        <FormField label="Your full name" name="name" autoComplete="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
      )}
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label={`Join ${company}`} pendingLabel="Joining..." className="btn btn-primary w-full py-3" />
    </form>
  );
}
