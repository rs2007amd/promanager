"use client";

import { useActionState } from "react";
import { submitWithoutReset } from "@/app/admin/accounts/submit-without-reset";
import type { FormState } from "@/lib/form-state";
import { FormField } from "./form-field";
import { FormMessage, SubmitButton } from "./form-status";

export function ContactEmailForm({ action, current }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; current: string | null }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} aria-label="Contact email" className="space-y-5">
      <FormField
        label="Contact email"
        name="contactEmail"
        type="email"
        required={false}
        autoComplete="off"
        defaultValue={state.values?.contactEmail ?? current ?? ""}
        errors={state.fieldErrors?.contactEmail}
        hint="Leave it empty to show only the company's name."
      />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Save contact email" pendingLabel="Saving..." />
    </form>
  );
}
