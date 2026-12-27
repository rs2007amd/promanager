"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function ResetTwoStepForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} aria-label="Reset two-step login" className="space-y-4">
      <FormField label="Why" name="resetReason" required={false} hint="Kept in the history" />
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Reset two-step login" className="btn btn-danger" />
    </form>
  );
}
