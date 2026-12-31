"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/form-state";
import { FormMessage, SubmitButton } from "./form-status";
import { UpgradePrompt } from "./upgrade-prompt";

// A button that runs a Server Action and shows its result message or error
export function ActionButton({
  action,
  label,
  confirmMessage,
  variant = "secondary",
  size,
}: {
  action: (prev: FormState) => Promise<FormState>;
  label: string;
  confirmMessage?: string;
  variant?: "primary" | "secondary" | "danger";
  size?: "sm";
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3">
      <SubmitButton
        pending={pending}
        label={label}
        pendingLabel="Working..."
        className={`btn btn-${variant}${size ? ` btn-${size}` : ""}`}
        onClick={(e) => {
          if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
        }}
      />
      {state.upgrade && <UpgradePrompt {...state.upgrade} />}
      <FormMessage error={state.error} success={state.message} />
    </form>
  );
}
