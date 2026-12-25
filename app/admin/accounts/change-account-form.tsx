"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function ChangeAccountForm({
  action,
  disabled,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  // The account's status now
  disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-4">
      <FormField label="Reason" name="reason" required={false} hint="Kept in the history" />
      <FormMessage error={state.error} />
      <SubmitButton
        pending={pending}
        label={disabled ? "Enable account" : "Disable account"}
        className={`btn ${disabled ? "btn-primary" : "btn-danger"}`}
      />
    </form>
  );
}
