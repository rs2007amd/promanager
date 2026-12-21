"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { FormMessage, SubmitButton } from "./form-status";

// A button that runs a Server Action and shows its result message or error
export function ActionButton({
  action,
  label,
  confirmMessage,
  variant = "secondary",
}: {
  action: (prev: FormState) => Promise<FormState>;
  label: string;
  confirmMessage?: string;
  variant?: "secondary" | "danger";
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3">
      <SubmitButton
        pending={pending}
        label={label}
        pendingLabel="Working..."
        className={`btn ${variant === "danger" ? "btn-danger" : "btn-secondary"}`}
        onClick={(e) => {
          if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
        }}
      />
      <FormMessage error={state.error} success={state.message} />
    </form>
  );
}
