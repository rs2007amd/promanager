"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { FormMessage, SubmitButton } from "./form-status";

export function DeleteButton({
  action,
  label,
  confirmMessage,
}: {
  action: (prev: FormState) => Promise<FormState>;
  label: string;
  confirmMessage: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3">
      <SubmitButton
        pending={pending}
        label={label}
        pendingLabel="Deleting..."
        className="btn btn-danger"
        onClick={(e) => {
          if (!confirm(confirmMessage)) e.preventDefault();
        }}
      />
      <FormMessage error={state.error} />
    </form>
  );
}
